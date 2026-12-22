import * as http from 'http';

jest.mock('vscode', () => ({
    workspace: { workspaceFolders: undefined, getConfiguration: () => ({ get: () => undefined }) },
    window: {},
    commands: { executeCommand: async () => undefined },
    Uri: { file: (p: string) => ({ fsPath: p }) },
}), { virtual: true });

import * as os from 'os';
import { ConfirmCommandDecision, runAgentLoop } from '../../src/agent/loop';
import { McpAgentTool, McpToolProvider } from '../../src/services/mcp-manager';

describe('ferramentas MCP no loop do agente', () => {
    let server: http.Server;
    let baseUrl: string;
    let responses: any[];
    let requests: any[];

    const text = (content: string) => ({ choices: [{ message: { content } }] });
    const call = (args: object) => ({ choices: [{ message: { tool_calls: [{ id: 'c', function: { name: 'mcp__notas__criar', arguments: JSON.stringify(args) } }] } }] });

    beforeAll(async () => {
        server = http.createServer((req, res) => {
            const chunks: Buffer[] = [];
            req.on('data', c => chunks.push(c));
            req.on('end', () => {
                requests.push(JSON.parse(Buffer.concat(chunks).toString('utf8')));
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify(responses.shift() ?? text('Pronto.')));
            });
        });
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        baseUrl = `http://127.0.0.1:${(server.address() as any).port}/v1/chat/completions`;
    });
    afterAll(() => new Promise(r => server.close(r)));
    beforeEach(() => { responses = []; requests = []; });

    function provider(autoApprove = false) {
        const tool: McpAgentTool = {
            definition: { name: 'mcp__notas__criar', description: 'Cria nota', parameters: { type: 'object', properties: {} } },
            server: 'notas', tool: 'criar', autoApprove,
        };
        const callTool = jest.fn(async (_t: McpAgentTool, _a: Record<string, unknown>) => 'nota criada');
        return { mcp: { getTools: () => [tool], callTool } as McpToolProvider, callTool };
    }

    function run(mcp: McpToolProvider, decision: ConfirmCommandDecision, opts: { auto?: boolean; chat?: boolean } = {}) {
        const confirm = jest.fn(async (_req: any) => decision);
        const done = runAgentLoop(
            'crie uma nota no servidor notas', '', os.tmpdir(), baseUrl, {}, [],
            () => {}, () => {}, () => {}, () => {}, async () => true, confirm, () => '', () => {},
            'm', !!opts.auto, undefined, undefined, 'lmstudio', undefined,
            undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined,
            undefined, !!opts.chat, 50, false, 'chroma', undefined, undefined, 8192, undefined, mcp
        );
        return { done, confirm };
    }
    const toolNames = (i: number) => (requests[i].tools ?? []).map((t: any) => t.function.name);

    it('oferece a ferramenta, pede aprovacao e devolve o resultado ao modelo', async () => {
        const { mcp, callTool } = provider();
        responses = [call({ t: 1 })];
        const { done, confirm } = run(mcp, 'once');
        expect(await done).toBe('Pronto.');
        expect(toolNames(0)).toContain('mcp__notas__criar');
        expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ mcpServer: 'notas', command: expect.stringContaining('"t": 1') }));
        expect(callTool.mock.calls[0][1]).toEqual({ t: 1 });
        expect(requests[1].messages.find((m: any) => m.role === 'tool').content).toBe('nota criada');
        // Pedido que cita o servidor nao e desviado para list_directory.
        expect(JSON.stringify(requests[0].messages)).not.toContain('Comece agora chamando');
    });

    it('nao chama o servidor quando o usuario bloqueia', async () => {
        const { mcp, callTool } = provider();
        responses = [call({})];
        await run(mcp, 'block').done;
        expect(callTool).not.toHaveBeenCalled();
        expect(requests[1].messages.find((m: any) => m.role === 'tool').content).toContain('[BLOCKED]');
    });

    it('pergunta tambem em AUTO, e "sessao" vale para as chamadas seguintes', async () => {
        const { mcp, callTool } = provider();
        responses = [call({ n: 1 }), call({ n: 2 })];
        const { done, confirm } = run(mcp, 'session', { auto: true });
        await done;
        expect(callTool).toHaveBeenCalledTimes(2);
        expect(confirm).toHaveBeenCalledTimes(1);
    });

    it('autoApprove dispensa a pergunta', async () => {
        const { mcp, callTool } = provider(true);
        responses = [call({})];
        const { done, confirm } = run(mcp, 'block');
        await done;
        expect(confirm).not.toHaveBeenCalled();
        expect(callTool).toHaveBeenCalledTimes(1);
    });

    it('reconhece a chamada emitida como texto por servidores sem tool-calling nativo', async () => {
        const { mcp, callTool } = provider(true);
        responses = [text('<tool_call>{"name":"mcp__notas__criar","arguments":{"t":"a"}}</tool_call>')];
        await run(mcp, 'once').done;
        expect(callTool.mock.calls[0][1]).toEqual({ t: 'a' });
    });

    it('nao expoe MCP no modo CHAT', async () => {
        const { mcp } = provider();
        await run(mcp, 'once', { chat: true }).done;
        expect(toolNames(0)).not.toContain('mcp__notas__criar');
    });
});
