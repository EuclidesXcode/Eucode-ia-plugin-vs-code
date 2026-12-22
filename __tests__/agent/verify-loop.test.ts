import * as fs from 'fs';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';

jest.mock('vscode', () => ({
    workspace: { workspaceFolders: undefined, getConfiguration: () => ({ get: () => undefined }) },
    window: {},
    commands: { executeCommand: async () => undefined },
    Uri: { file: (p: string) => ({ fsPath: p }) },
}), { virtual: true });

import { classifyApiError } from '../../src/services/api-client';
import { runAgentLoop, TodoItem } from '../../src/agent/loop';

type Reply = { fail?: boolean; text?: string; tool?: [string, object] };

describe('agente: plano vira lista e trabalho e validado', () => {
    let server: http.Server, url: string, project: string;
    let replies: Reply[], requests: any[], lists: TodoItem[][];

    beforeAll(async () => {
        server = http.createServer((req, res) => {
            const chunks: Buffer[] = [];
            req.on('data', c => chunks.push(c));
            req.on('end', () => {
                requests.push(JSON.parse(Buffer.concat(chunks).toString('utf8')));
                const r = replies.shift() ?? { text: 'Pronto.' };
                if (r.fail) { res.statusCode = 400; res.end('{"error":"Engine protocol predict stream returned an error: bad allocation"}'); return; }
                const send = (delta: object) => res.write(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`);
                res.setHeader('Content-Type', 'text/event-stream');
                if (r.text) { send({ content: r.text }); }
                if (r.tool) { send({ tool_calls: [{ index: 0, id: 'c' + requests.length, function: { name: r.tool[0], arguments: JSON.stringify(r.tool[1]) } }] }); }
                res.end('data: [DONE]\n\n');
            });
        });
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        url = `http://127.0.0.1:${(server.address() as any).port}/v1/chat/completions`;
    });
    afterAll(() => new Promise<void>(r => server.close(() => r())));
    beforeEach(() => { replies = []; requests = []; lists = []; project = fs.mkdtempSync(path.join(os.tmpdir(), 'eucode-valida-')); });
    afterEach(() => fs.rmSync(project, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

    const run = (prompt: string, options: object = { verify: true }, auto = false) => runAgentLoop(
        prompt, '', project, url, {}, [],
        () => {}, () => {}, () => {}, () => {},
        async () => true, async () => 'once',
        () => '', todos => { lists.push(todos); },
        'test-model', auto, undefined, undefined, 'mlx', undefined,
        undefined, () => {}, undefined, undefined, undefined, undefined, undefined, undefined,
        undefined, 'valida-' + Math.random(), false, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, [project], options as any
    );
    const last = (i: number) => String(requests[i].messages.at(-1).content);
    const write = (filePath: string, content = 'module.exports = 1;\n'): Reply => ({ tool: ['write_local_file', { filePath, content }] });
    const PLAN = '**Plano de Ação:**\n1. Criar o a.js\n2. Criar o b.js\n3. Conferir';

    it('plano escrito no texto vira lista e nao se repete', async () => {
        replies = [{ text: PLAN, tool: write('a.js').tool }, { text: PLAN, tool: write('b.js').tool }];
        await run('crie os arquivos', {});
        expect(lists).toHaveLength(1);
        expect(lists[0].map(t => t.status)).toEqual(['in_progress', 'pending', 'pending']);
        expect(JSON.stringify(requests[1].messages)).toContain('todo_update');
        expect(last(2)).toContain('[Lista de tarefas] Em andamento: "Criar o a.js"');
    });

    it('lista reenviada igual devolve o proximo passo', async () => {
        const todos = [{ content: 'Criar a.js', status: 'in_progress' }, { content: 'Testar', status: 'pending' }];
        replies = [{ tool: ['todo_update', { todos }] }, { tool: ['todo_update', { todos }] }, { text: 'Qual pasta?' }];
        await run('crie', {});
        expect(last(1)).toContain('Proximo passo: "Criar a.js"');
        expect(last(2)).toContain('[SEM MUDANCA]');
    });

    it('edicao que nao casa devolve o arquivo atual', async () => {
        fs.writeFileSync(path.join(project, 'a.html'), '<h1>A</h1><p>B</p>');
        replies = [{ tool: ['edit_file', { filePath: 'a.html', old_string: '<h1>A</h1>\n<p>B</p>', new_string: 'x' }] }, { text: 'Qual texto?' }];
        await run('troque', {});
        expect(last(1)).toContain('<h1>A</h1><p>B</p>');
    });

    it('resposta que so apresenta um plano nao cria lista', async () => {
        replies = [{ text: `${PLAN}\n\nPosso seguir?` }];
        await run('me apresente um plano', {});
        expect(lists).toHaveLength(0);
    });

    it('cobra o teste antes de encerrar e aceita quando passa', async () => {
        fs.writeFileSync(path.join(project, 'package.json'), JSON.stringify({ scripts: { test: 'node -e "process.exit(0)"' } }));
        replies = [write('a.js'), { text: 'Terminei o a.js.' }, { tool: ['run_command', { command: 'npm test' }] }, { text: 'Terminei e os testes passaram.' }];
        expect(await run('crie o a.js')).toBe('Terminei e os testes passaram.');
        expect(last(2)).toContain('`npm test`');
    }, 20000);

    it('sem validar, a resposta avisa', async () => {
        replies = [write('a.js'), { text: 'Feito 1.' }, { text: 'Feito 2.' }, { text: 'Feito 3.' }];
        const out = await run('crie o a.js');
        expect(out).toMatch(/^Feito 3\.[\s\S]*Validacao incompleta/);
        expect(requests).toHaveLength(4);
    });

    it('desligado ou sem alteracao de codigo, nao cobra', async () => {
        replies = [write('a.js'), { text: 'Terminei.' }];
        expect(await run('crie o a.js', {})).toBe('Terminei.');
        replies = [write('nota.md', 'oi'), { text: 'Terminei.' }];
        expect(await run('crie a nota')).toBe('Terminei.');
    });

    it('em AUTO, projeto sem build nao fica preso pedindo build', async () => {
        replies = [write('a.js'), { text: 'Terminei.' }, { tool: ['run_command', { command: 'node a.js' }] }, { text: 'Terminei e executei.' }];
        expect(await run('crie o a.js', { verify: true }, true)).toBe('Terminei e executei.');
    }, 20000);

    const PRINT = { base64: 'QUJD', mimeType: 'image/png' };

    it('print anexado chega ao agente, que segue usando as ferramentas', async () => {
        fs.writeFileSync(path.join(project, 'Chat.tsx'), 'export const Chat = 1;\n');
        replies = [{ text: `<|tool_call>call:read_file{path: "Chat.tsx"}<tool_call|>` }, { text: 'O erro esta no className.' }];
        expect(await run('to tomando erro', { image: PRINT })).toBe('O erro esta no className.');
        expect(requests[0].messages.find((m: any) => Array.isArray(m.content)).content[0].image_url.url).toBe('data:image/png;base64,QUJD');
        expect(requests[0].tools.length).toBeGreaterThan(3);
        const sent = JSON.stringify(requests[1].messages);
        expect(sent).toContain('export const Chat');
        expect(sent.split('QUJD')).toHaveLength(2);      // continua anexado, uma vez so
    });

    it('falha momentanea do servidor nao derruba a tarefa', async () => {
        replies = [{ fail: true }, { text: 'Li o print.' }];
        expect(classifyApiError('API retornou 400: Engine protocol predict request failed: fetch failed').reason).toBe('server_error');
        expect(await run('veja o erro', { image: PRINT })).toBe('Li o print.');
        replies = [{ fail: true }, { fail: true }, { fail: true }, { text: 'tarde demais' }];
        expect(await run('veja o erro')).toContain('memoria');
    }, 20000);

    it('chamada cortada e refeita em vez de aparecer no chat', async () => {
        replies = [{ text: '<|tool_call>call:read_file{path: "Ch' }, { text: 'Resposta certa.' }];
        expect(await run('veja o erro', { image: PRINT })).toBe('Resposta certa.');
        expect(last(1)).toContain('nao foi reconhecida');
    });
});
