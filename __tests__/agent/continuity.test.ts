import * as fs from 'fs';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';

let mockRoot = '';
jest.mock('vscode', () => ({
    workspace: { get workspaceFolders() { return [{ uri: { fsPath: mockRoot } }]; }, getConfiguration: () => ({ get: () => undefined }) },
    window: {}, commands: { executeCommand: async () => undefined }, Uri: { file: (p: string) => ({ fsPath: p }) },
}), { virtual: true });

import { parseTodos, runAgentLoop } from '../../src/agent/loop';
import { loadSessionMemory } from '../../src/services/memory-service';

describe('continuidade, contexto e acesso ao computador', () => {
    let server: http.Server, url: string, requests: any[], base: string, project: string, outside: string;
    let reply: (body: any, n: number) => any;
    const text = (content: string) => ({ choices: [{ message: { content } }] });
    const call = (name: string, args: object) => ({ choices: [{ message: { tool_calls: [{ id: 'c', function: { name, arguments: JSON.stringify(args) } }] } }] });

    beforeAll(async () => {
        server = http.createServer((req, res) => {
            const chunks: Buffer[] = [];
            req.on('data', c => chunks.push(c));
            req.on('end', () => {
                const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
                requests.push(body);
                const out = reply(body, requests.length) ?? text('SEM RESPOSTA PREVISTA');
                res.statusCode = out.status ?? 200;
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify(out));
            });
        });
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        url = `http://127.0.0.1:${(server.address() as any).port}/v1/chat/completions`;
    });
    afterAll(() => new Promise(r => server.close(r)));
    beforeEach(() => {
        requests = [];
        base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'cont-')));
        project = mockRoot = path.join(base, 'projeto'); outside = path.join(base, 'fora');
        fs.mkdirSync(project); fs.mkdirSync(outside);
    });
    afterEach(() => fs.rmSync(base, { recursive: true, force: true }));

    function run(prompt: string, o: { decision?: string; auto?: boolean; budget?: number; roots?: string[] } = {}) {
        let inject!: (m: { text: string }) => void;
        const confirm = jest.fn(async (_r: any) => (o.decision ?? 'once') as any);
        const write = jest.fn(async (_r: any) => true);
        const status: string[] = [], todos: any[] = [];
        const done = runAgentLoop(
            prompt, '', project, url, {}, [], s => { status.push(s); }, () => {}, () => {}, () => {}, write, confirm, () => '', t => { todos.push(t); },
            'm', !!o.auto, undefined, h => { inject = h; }, 'lmstudio', undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined,
            'sessao', false, 50, false, 'chroma', undefined, undefined, o.budget ?? 8192, undefined, undefined, undefined, o.roots ?? [project]
        );
        return { done, confirm, write, status, todos, inject: (m: string) => inject({ text: m }) };
    }
    const all = (i: number) => JSON.stringify(requests[i].messages);

    it('mensagem enviada durante a resposta final nao se perde: a tarefa continua com ela', async () => {
        let r!: ReturnType<typeof run>;
        reply = (_b, n) => { if (n === 1) { r.inject('use tambem o arquivo B'); return text('Terminei o A.'); } return text('Agora o B tambem.'); };
        r = run('analise A');
        expect(await r.done).toBe('Agora o B tambem.');
        expect(requests).toHaveLength(2);
        expect(all(1)).toContain('Terminei o A.');
        expect(all(1)).toContain('use tambem o arquivo B');
        expect(all(1)).toContain('analise A');
    });

    it('tarefa maior que a janela: compacta, guarda os pedidos e permite recall', async () => {
        for (let i = 0; i < 12; i++) { fs.writeFileSync(path.join(project, `f${i}.md`), `arquivo ${i}\n${'conteudo longo '.repeat(400)}\nSEGREDO${i}`); }
        let step = 0, r!: ReturnType<typeof run>;
        reply = (body) => {
            if (!body.tools) { expect(body.tool_choice).toBeUndefined(); return text('RESUMO: ja li alguns arquivos'); }
            if (step === 3) { r.inject('nao esqueca do limao'); }
            if (step < 12) { return call('read_local_file', { filePath: path.join(project, `f${step++}.md`) }); }
            if (step++ === 12) { return call('recall', { id: 1, query: 'SEGREDO0' }); }
            return text('Fim.');
        };
        r = run('leia tudo');
        expect(await r.done).toBe('Fim.');
        const main = requests.filter(q => q.tools);
        const biggest = Math.max(...main.map(q => JSON.stringify(q).length));
        expect(biggest).toBeLessThan(8192 * 3.5);
        const last = JSON.stringify(main[main.length - 1].messages);
        for (const part of ['leia tudo', 'nao esqueca do limao', 'RESUMO: ja li', 'SEGREDO0']) { expect(last).toContain(part); }
        expect(r.status).toContain('Compactando o contexto da tarefa...');
        expect(loadSessionMemory('sessao').lastTask).toContain('leia tudo');
    });

    it('servidor recusa por tamanho: compacta e tenta de novo', async () => {
        let n = 0;
        reply = () => {
            n++;
            if (n <= 3) { return call('list_directory', { dirPath: path.join(project, `d${n}`) }); }
            if (n === 4) { return { status: 400, error: { message: 'context length exceeded' } }; }
            return text('Consegui.');
        };
        expect(await run('liste').done).toBe('Consegui.');
    });

    it('fora do projeto pede permissao; recusa nao le, e a pasta liberada nao pergunta de novo', async () => {
        fs.writeFileSync(path.join(outside, 'a.txt'), 'CONTEUDO-A'); fs.writeFileSync(path.join(outside, 'b.txt'), 'CONTEUDO-B');
        const seq = () => { let n = 0; reply = () => [call('read_local_file', { filePath: path.join(outside, 'a.txt') }), call('read_local_file', { filePath: path.join(outside, 'b.txt') }), text('ok')][n++]; };
        seq();
        const no = run('leia', { decision: 'block' });
        await no.done;
        expect(all(requests.length - 1)).toContain('[BLOCKED]');
        expect(all(requests.length - 1)).not.toContain('CONTEUDO');
        seq();
        const yes = run('leia', { decision: 'session', auto: true });
        await yes.done;
        expect(yes.confirm).toHaveBeenCalledTimes(1);
        expect(yes.confirm.mock.calls[0][0].access).toMatchObject({ folder: outside, action: 'ler' });
        expect(all(requests.length - 1)).toContain('CONTEUDO-B');
    });

    it('gravar fora do projeto mostra o diff mesmo em AUTO', async () => {
        const target = path.join(outside, 'novo.txt');
        let n = 0;
        reply = () => [call('write_local_file', { filePath: target, content: 'oi' }), call('run_command', { command: 'npm --version' })][n++] ?? text('Pronto.');
        const r = run('grave', { auto: true });
        r.write.mockResolvedValue(false);
        await r.done;
        expect(r.write.mock.calls[0][0]).toMatchObject({ filePath: target, after: 'oi' });
        expect(fs.existsSync(target)).toBe(false);
    }, 40000);

    it('a busca cobre todas as pastas abertas, por conteudo e por nome, sem acento', async () => {
        const second = path.join(base, 'segundo');
        fs.mkdirSync(second);
        fs.writeFileSync(path.join(second, 'CompetenciaService.java'), 'class X { /* Competência */ }');
        let n = 0;
        reply = () => (n++ === 0 ? call('search_in_workspace', { query: 'competencia' }) : text('ok'));
        const r = run('ache', { roots: [project, second] });
        await r.done;
        const out = requests[1].messages.find((m: any) => m.role === 'tool').content;
        expect(out).toContain('Arquivos e pastas com esse nome');
        expect(out).toContain('CompetenciaService.java:1:');
        expect(r.confirm).not.toHaveBeenCalled();
    });

    it('lista com itens abertos: lembra uma vez e entrega a resposta original, sem trocar por um comentario', async () => {
        const list = (a: string, b: string) => call('todo_update', { intro: 'Vou ler e corrigir.', todos: [{ content: 'Ler', status: a }, { content: 'Corrigir', status: b }] });
        for (const last of [list('completed', 'completed'), text('Lista ok.')]) {
            requests = [];
            reply = (_b, n) => [list('completed', 'in_progress'), text('O calculo esta certo agora.'), last][n - 1];
            const r = run('leia e corrija');
            expect(await r.done).toBe('O calculo esta certo agora.');
            expect(requests).toHaveLength(3);
            expect(requests[1].messages[0].content).toContain('[>] Corrigir');
            expect(all(2)).toContain('itens em aberto: Corrigir');
        }
    });

    it('lista em formatos que modelos pequenos enviam', () => {
        expect(parseTodos('[{"task":"A","status":"done"},"B"]')).toEqual([{ content: 'A', status: 'completed' }, { content: 'B', status: 'in_progress' }]);
        expect(parseTodos('nada')).toEqual([]);
    });

    it('sem projeto aberto, listar ou pesquisar sem caminho tambem pede permissao', async () => {
        for (const step of [call('list_directory', {}), call('search_in_workspace', { query: 'SEGREDO' })]) {
            requests = [];
            fs.writeFileSync(path.join(project, 'x.txt'), 'SEGREDO');
            reply = (_b, n) => (n === 1 ? step : text('ok'));
            const r = run('veja', { roots: [], decision: 'block' });
            await r.done;
            expect(r.confirm).toHaveBeenCalledTimes(1);
            expect(all(1)).toContain('[BLOCKED]');
            expect(all(1)).not.toContain('x.txt');
        }
    });
});
