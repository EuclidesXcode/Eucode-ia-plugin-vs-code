import * as fs from 'fs';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';

jest.mock('vscode', () => ({
    workspace: { workspaceFolders: undefined, getConfiguration: () => ({ get: () => undefined }) },
    window: {}, commands: { executeCommand: async () => undefined }, Uri: { file: (p: string) => ({ fsPath: p }) },
}), { virtual: true });

import { runAgentLoop } from '../../src/agent/loop';
import { discoverSkills } from '../../src/services/skills';

describe('skills no loop do agente', () => {
    let server: http.Server, url: string, responses: any[], requests: any[], dir: string;
    const call = (name: string, args: object) => ({ choices: [{ message: { tool_calls: [{ id: 'c', function: { name, arguments: JSON.stringify(args) } }] } }] });

    beforeAll(async () => {
        server = http.createServer((req, res) => {
            const chunks: Buffer[] = [];
            req.on('data', c => chunks.push(c));
            req.on('end', () => {
                requests.push(JSON.parse(Buffer.concat(chunks).toString('utf8')));
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify(responses.shift() ?? { choices: [{ message: { content: 'Pronto.' } }] }));
            });
        });
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        url = `http://127.0.0.1:${(server.address() as any).port}/v1/chat/completions`;
    });
    afterAll(() => new Promise(r => server.close(r)));
    beforeEach(() => {
        responses = []; requests = [];
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skl-'));
        const d = path.join(dir, '.claude', 'skills', 'saudar');
        fs.mkdirSync(d, { recursive: true });
        fs.writeFileSync(path.join(d, 'SKILL.md'), '---\nname: saudar\ndescription: Escreve saudacoes\n---\nDiga BOMDIA para $ARGUMENTS.');
    });
    afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

    function run(prompt: string, approve = true, opts: { auto?: boolean; chat?: boolean } = {}) {
        const confirm = jest.fn(async (_r: any) => approve);
        const created = jest.fn();
        const own = path.join(dir, '.eucode', 'skills');
        const done = runAgentLoop(
            prompt, '', dir, url, {}, [], () => {}, () => {}, () => {}, () => {}, confirm, async () => 'block', () => '', () => {},
            'm', !!opts.auto, undefined, undefined, 'lmstudio', undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined,
            undefined, !!opts.chat, 50, false, 'chroma', undefined, undefined, 8192, undefined, undefined,
            { skills: discoverSkills([], dir), ownDirs: { global: own, workspace: null }, onCreated: created }
        );
        return { done, confirm, created, own };
    }
    const system = (i: number) => requests[i].messages[0].content as string;
    const tools = (i: number) => (requests[i].tools ?? []).map((t: any) => t.function.name);
    const toolReply = (i: number) => requests[i].messages.find((m: any) => m.role === 'tool').content;

    it('mostra o catalogo e carrega a skill que o modelo pedir', async () => {
        responses = [call('use_skill', { name: 'saudar' })];
        await run('escreva uma saudacao').done;
        expect(system(0)).toContain('- saudar: Escreve saudacoes');
        expect(system(0)).not.toContain('BOMDIA');
        expect(tools(0)).toContain('use_skill');
        expect(tools(0)).not.toContain('create_skill');
        expect(toolReply(1)).toContain('carregada');
        expect(system(1)).toContain('BOMDIA');
    });

    it('/nome ja comeca com a skill e os argumentos, inclusive em CHAT', async () => {
        await run('/saudar Ana').done;
        expect(system(0)).toContain('Diga BOMDIA para Ana.');
        expect(JSON.stringify(requests[0].messages)).not.toContain('Comece agora chamando');
        requests = [];
        await run('/saudar Bia', true, { chat: true }).done;
        expect(system(0)).toContain('BOMDIA para Bia');
        expect(tools(0)).not.toContain('use_skill');
    });

    it('cria uma skill so depois da aprovacao, mesmo em AUTO', async () => {
        const args = { name: 'nova', description: 'd', content: 'c', scope: 'global' };
        responses = [call('create_skill', args)];
        const no = run('crie uma skill nova', false, { auto: true });
        await no.done;
        expect(no.confirm).toHaveBeenCalledTimes(1);
        expect(toolReply(1)).toContain('[BLOCKED]');
        expect(fs.existsSync(no.own)).toBe(false);

        requests = []; responses = [call('create_skill', args)];
        const yes = run('crie uma skill nova', true, { auto: true });
        await yes.done;
        expect(yes.confirm.mock.calls[0][0]).toMatchObject({ before: null, after: expect.stringContaining('name: nova') });
        expect(fs.readFileSync(path.join(yes.own, 'nova', 'SKILL.md'), 'utf8')).toContain('description: "d"');
        expect(yes.created).toHaveBeenCalled();
    });

    it('nome inexistente devolve as opcoes', async () => {
        responses = [call('use_skill', { name: 'xyz' })];
        await run('oi').done;
        expect(toolReply(1)).toContain('Disponiveis: saudar');
    });
});
