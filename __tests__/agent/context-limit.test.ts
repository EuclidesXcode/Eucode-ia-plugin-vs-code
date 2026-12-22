import * as fs from 'fs';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';

let mockRoot = '';
jest.mock('vscode', () => ({
    workspace: { get workspaceFolders() { return [{ uri: { fsPath: mockRoot } }]; }, getConfiguration: () => ({ get: () => undefined }) },
    window: {}, commands: { executeCommand: async () => undefined }, Uri: { file: (p: string) => ({ fsPath: p }) },
}), { virtual: true });

import { runAgentLoop } from '../../src/agent/loop';
import { classifyApiError, parseOverflow } from '../../src/services/api-client';
import { CliHelper } from '../../src/services/cli-helper';
import { HistoryEntry } from '../../src/services/history-service';
import { findBrowser } from '../../src/services/page-check';
import { checkpointName } from '../../src/services/mcp-checkpoint';
import { McpAgentTool, McpToolProvider } from '../../src/services/mcp-manager';

// Servidor com janela de verdade: recusa o que passa dela, como o LM Studio.
describe('limite de contexto do modelo local', () => {
    let server: http.Server, url: string, root: string, project: string;
    let window = 8192, accepted: any[], refused: number, status: string[];
    let reply: (body: any, n: number) => any;
    const CHARS = 2.8; // codigo em portugues rende menos que a estimativa inicial
    const text = (content: string) => ({ content });
    const call = (name: string, args: object) => ({ content: null, tool_calls: [{ id: 'c' + Math.random(), function: { name, arguments: JSON.stringify(args) } }] });

    beforeAll(async () => {
        server = http.createServer((req, res) => {
            const chunks: Buffer[] = [];
            req.on('data', c => chunks.push(c));
            req.on('end', () => {
                const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
                const tokens = Math.round(JSON.stringify([body.messages, body.tools]).length / CHARS);
                res.setHeader('Content-Type', 'application/json');
                if (tokens > window) {
                    refused++;
                    res.statusCode = 400;
                    res.end(JSON.stringify({ error: `Engine protocol predict request returned 400: {"error":{"code":400,"message":"request (${tokens} tokens) exceeds the available context size (${window} tokens), try increasing it","n_prompt_tokens":${tokens},"n_ctx":${window}}}` }));
                    return;
                }
                if (body.tools) { accepted.push(body); }
                res.end(JSON.stringify({ choices: [{ message: body.tools ? reply(body, accepted.length) : text('RESUMO') }] }));
            });
        });
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        url = `http://127.0.0.1:${(server.address() as any).port}/v1/chat/completions`;
    });
    afterAll(() => new Promise<void>(r => server.close(() => r())));
    beforeEach(() => {
        window = 8192; accepted = []; refused = 0; status = [];
        root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'eucode-limite-')));
        project = mockRoot = path.join(root, 'projeto');
        fs.mkdirSync(project);
    });
    afterEach(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

    function memoryServer(extra = 0) {
        const saved = new Map<string, any>();
        const tool = (name: string): McpAgentTool => ({ definition: { name: `mcp__memory__${name}`, description: 'x'.repeat(900), parameters: { type: 'object', properties: {} } }, server: 'memory', tool: name, autoApprove: false });
        const tools = ['create_entities', 'delete_entities', 'open_nodes', ...Array.from({ length: extra }, (_, i) => `extra${i}`)].map(tool);
        const mcp: McpToolProvider = {
            getTools: () => tools,
            callTool: async (t: McpAgentTool, a: any) => {
                if (t.tool === 'delete_entities') { a.entityNames.forEach((n: string) => saved.delete(n)); return 'ok'; }
                if (t.tool === 'create_entities') { a.entities.forEach((e: any) => saved.set(e.name, e)); return JSON.stringify(a.entities); }
                return JSON.stringify({ entities: a.names.flatMap((n: string) => saved.get(n) ?? []), relations: [] }, null, 2);
            },
        };
        return { mcp, saved };
    }
    const run = (prompt: string, o: { history?: HistoryEntry[]; context?: string; budget?: number; mcp?: McpToolProvider; cli?: CliHelper; session?: string } = {}) => runAgentLoop(
        prompt, o.context ?? '', project, url, {}, o.history ?? [], s => { status.push(s); }, () => {}, () => {}, () => {}, async () => true, async () => 'once', () => '', () => {},
        'm', false, undefined, undefined, 'lmstudio', undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined,
        o.session ?? 's' + Math.random(), false, 50, false, 'chroma', undefined, undefined, o.budget ?? 8192, undefined, o.mcp, undefined, [project],
        o.cli ? { cliHelper: { cli: o.cli, ask: false } } : {}
    );
    const seen = (b: any) => JSON.stringify(b.messages);

    it('le os numeros da recusa', () => {
        const raw = 'request (8350 tokens) exceeds the available context size (8192 tokens), try increasing it';
        expect(parseOverflow(raw)).toEqual({ requested: 8350, window: 8192 });
        expect(parseOverflow('{"n_prompt_tokens":8198,"n_ctx":4096}')).toEqual({ requested: 8198, window: 4096 });
        expect(parseOverflow('prompt is too long: 210000 tokens > 200000 maximum')).toEqual({ requested: 210000, window: 200000 });
        expect(classifyApiError(raw).reason).toBe('context_too_large');
    });

    it('o caso do print: parte fixa enorme e arquivo lido cabem, com o pedido intacto', async () => {
        fs.writeFileSync(path.join(project, 'Chat.tsx'), 'const linha = "código";\n'.repeat(800));
        const history: HistoryEntry[] = Array.from({ length: 6 }, (_, i) => [
            { role: 'user' as const, content: `pedido ${i} ` + 'detalhe '.repeat(200), timestamp: 0 },
            { role: 'assistant' as const, content: i === 5 ? '⚠ A conversa excedeu o limite de tokens do modelo.' : 'resposta '.repeat(180), timestamp: 0 },
        ]).flat();
        history.push({ role: 'user', content: 'atual', timestamp: 0 });
        reply = (_b, n) => n < 4 ? call('read_local_file', { filePath: 'Chat.tsx', x: n }) : text('Chat flutuante feito.');
        const out = await run('deixe o chat flutuante', { history, context: '# EDITOR ERRORS\n' + '[ERROR] src/a.tsx:1:1 tipo errado\n'.repeat(120), mcp: memoryServer(6).mcp });
        expect(out).toBe('Chat flutuante feito.');
        accepted.forEach(b => {
            expect(b.messages.some((m: any) => m.role === 'user' && m.content === 'deixe o chat flutuante')).toBe(true);
            expect(seen(b)).not.toContain('excedeu o limite');
        });
        expect(refused).toBeLessThanOrEqual(1);
    });

    it('modelo recarregado com janela menor no meio da tarefa: aprende e continua', async () => {
        for (let i = 0; i < 6; i++) { fs.writeFileSync(path.join(project, `f${i}.ts`), `// ${i}\n` + 'export const valor = 1;\n'.repeat(500)); }
        const { mcp, saved } = memoryServer();
        const todos = [{ content: 'Ler tudo', status: 'in_progress' }, { content: 'Resumir', status: 'pending' }];
        reply = (_b, n) => {
            if (n === 1) { return call('todo_update', { todos }); }
            if (n === 4) { window = 4096; }
            return n < 8 ? call('read_local_file', { filePath: `f${n - 2}.ts` }) : text('Qual o proximo?');
        };
        expect(await run('leia os arquivos do projeto', { budget: 32768, mcp })).toBe('Qual o proximo?');
        const last = accepted[accepted.length - 1];
        expect(seen(last)).toContain('leia os arquivos do projeto');
        expect(last.messages[0].content).toContain('Ler tudo');
        expect(refused).toBeGreaterThan(0);
        expect(refused).toBeLessThanOrEqual(5);
        // O contexto base foi para o MCP e volta em uma conversa nova.
        const kept = saved.get(checkpointName(project)).observations[0];
        expect(kept).toContain('leia os arquivos do projeto');
        expect(kept).toContain('Ler tudo');
        accepted = [];
        reply = () => text('Continuando?');
        await run('continue de onde parou', { mcp });
        expect(accepted[0].messages[0].content).toContain('TAREFA ANTERIOR NESTE PROJETO');
        expect(accepted[0].messages[0].content).toContain('leia os arquivos do projeto');
        accepted = [];
        await run('crie um botao', { mcp });
        expect(accepted[0].messages[0].content).not.toContain('TAREFA ANTERIOR');
    });

    it('lista reenviada sem mudanca some ate outra ferramenta rodar', async () => {
        const todos = [{ content: 'Validar', status: 'in_progress' }];
        reply = (_b, n) => n < 3 ? call('todo_update', { todos }) : n === 3 ? call('list_directory', { dirPath: project }) : text('Tudo certo?');
        await run('confira');
        const has = accepted.map(b => b.tools.some((t: any) => t.function.name === 'todo_update'));
        expect(has).toEqual([true, true, false, true]);
    });

    it('nao sobe servidor para conferir pagina estatica', async () => {
        const html = path.join(project, 'index.html');
        reply = (_b, n) => n === 1 ? call('write_local_file', { filePath: html, content: '<h1>Oi</h1>' })
            : n === 2 ? call('run_command', { command: 'python -m http.server 8000' }) : text('Ok?');
        await run('crie a pagina');
        // Sem navegador instalado nao ha check_page, e o comando segue o caminho normal.
        if (findBrowser()) { expect(accepted[2].messages.some((m: any) => String(m.content).includes('[NAO EXECUTADO]'))).toBe(true); }
    });

    it('queda do motor do modelo e tratada como falha passageira', () => {
        expect(classifyApiError('API stream error : terminated').reason).toBe('server_error');
    });

    it('nao coube de jeito nenhum: explica o que fazer, sem laco', async () => {
        window = 300;
        reply = () => text('x');
        const out = await run('oi');
        expect(out).toContain('300 tokens');
        expect(out).toContain('Context Length');
        expect(refused).toBe(6);
    });

    describe('CLI como apoio', () => {
        const fake = (output: string): CliHelper => {
            const js = path.join(root, 'cli.js');
            fs.writeFileSync(js, `process.stdin.resume();process.stdin.on('end',()=>{require('fs').appendFileSync(${JSON.stringify(path.join(root, 'chamadas'))},'x');console.log(${JSON.stringify(output)})})`);
            const win = process.platform === 'win32', command = path.join(root, win ? 'claude.cmd' : 'claude');
            fs.writeFileSync(command, win ? `@node "${js}" %*\r\n` : `#!/bin/sh\nexec node "${js}"\n`, { mode: 0o755 });
            return { name: 'claude', label: 'Claude Code', command };
        };
        const calls = () => fs.readFileSync(path.join(root, 'chamadas'), 'utf8').length;
        const tools = (b: any) => b.tools.map((t: any) => t.function.name);

        it.each([
            ['erro', { type: 'result', subtype: 'success', is_error: true, result: "You've hit your limit · resets 5pm" }],
            ['texto comum', { type: 'result', subtype: 'success', is_error: false, result: 'Claude AI usage limit reached' }],
        ])('limite de uso (%s): o modelo local assume e termina', async (_n, event) => {
            const cli = fake(JSON.stringify(event));
            reply = (_b, n) => n === 1 ? call('delegate_task', { task: 'refatorar' })
                : n === 2 ? text('O Claude atingiu o limite, tente mais tarde.')
                : n === 3 ? call('write_local_file', { filePath: 'a.ts', content: 'export {};\n' }) : text('Refatorado.');
            expect(await run('refatore o modulo', { cli })).toBe('Refatorado.');
            expect(fs.existsSync(path.join(project, 'a.ts'))).toBe(true);
            expect(tools(accepted[0])).toContain('delegate_task');
            expect(tools(accepted[1])).not.toContain('delegate_task');
            expect(seen(accepted[1])).toContain('limite de uso da conta atingido');
            expect(seen(accepted[2])).toContain('Voce nao depende do reforco');
            expect(status.join('\n')).toContain('Seguindo com o modelo local');
            // Na mensagem seguinte nem tenta: o limite ainda vale.
            accepted = []; reply = () => text('Ok?');
            await run('refatore outro modulo', { cli });
            expect(tools(accepted[0])).not.toContain('delegate_task');
            expect(calls()).toBe(1);
        }, 20000);

        it('tarefa comum nao oferece o CLI', async () => {
            reply = () => text('Feito?');
            await run('troque a cor do botao', { cli: fake('') });
            expect(tools(accepted[0])).not.toContain('delegate_task');
        });
    });
});
