import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { McpAgentTool, McpManager, McpScope, agentToolName, mentionsMcp, parseMcpConfig, selectMcpTools } from '../../src/services/mcp-manager';

const FAKE = path.join(__dirname, '..', 'fixtures', 'fake-mcp-server.js');

describe('parseMcpConfig', () => {
    it('aceita os validos e explica os invalidos', () => {
        const { servers, errors } = parseMcpConfig(JSON.stringify({
            mcpServers: {
                local: { command: 'node', args: ['x.js'] },
                http: { type: 'http', url: 'http://localhost/mcp' },
                ambos: { command: 'node', url: 'http://localhost/mcp' },
                sse: { type: 'sse', url: 'http://localhost/sse' },
                args: { command: 'node', args: 'x.js' },
            },
        }), 'global');
        expect(servers.map(s => s.name)).toEqual(['local', 'http']);
        expect(errors).toHaveLength(3);
        expect(parseMcpConfig('{', 'global').errors[0]).toContain('JSON invalido');
        expect(parseMcpConfig('[]', 'global').errors[0]).toContain('mcpServers');
    });

    it('muda o fingerprint quando qualquer campo muda', () => {
        const fp = (cfg: object) => parseMcpConfig(JSON.stringify({ mcpServers: { a: cfg } }), 'workspace').servers[0].fingerprint;
        expect(fp({ command: 'node' })).toBe(fp({ command: 'node' }));
        expect(fp({ command: 'node' })).not.toBe(fp({ command: 'node', autoApprove: ['*'] }));
    });
});

describe('nomes e selecao', () => {
    const tool = (server: string, name: string, description = ''): McpAgentTool => ({
        definition: { name: agentToolName(server, name, new Set()), description, parameters: { type: 'object', properties: {} } },
        server, tool: name, autoApprove: false,
    });

    it('gera nomes validos, curtos e sem colisao', () => {
        const taken = new Set<string>();
        const names = [agentToolName('meu-srv', 'get.item', taken), agentToolName('meu-srv', 'get-item', taken), agentToolName('s', 'x'.repeat(100), taken)];
        expect(new Set(names).size).toBe(3);
        names.forEach(n => expect(n).toMatch(/^[A-Za-z0-9_]{1,64}$/));
    });

    it('envia tudo quando cabe e prioriza as relevantes quando nao cabe', () => {
        const few = [tool('a', 'x'), tool('a', 'y')];
        expect(selectMcpTools(few, 'oi', 2048)).toEqual({ selected: few, hidden: 0 });
        const many = [...Array(60)].map((_, i) => tool('memoria', `tool_${i}`, 'd'.repeat(200)));
        const wanted = tool('memoria', 'list_tickets', 'Lista os tickets abertos');
        const { selected, hidden } = selectMcpTools([...many, wanted], 'quais tickets estao abertos?', 2048);
        expect(selected).toContain(wanted);
        expect(hidden).toBeGreaterThan(0);
        expect(JSON.stringify(selected.map(t => t.definition)).length).toBeLessThan(4400);
    });

    it('reconhece o servidor citado no pedido', () => {
        const tools = [tool('assistant-memory', 'search')];
        expect(mentionsMcp('procure no assistant memory', tools)).toBe(true);
        expect(mentionsMcp('use o MCP', tools)).toBe(true);
        expect(mentionsMcp('corrija o login', tools)).toBe(false);
    });
});

describe('McpManager', () => {
    let dir: string;
    let manager: McpManager;
    const approve = jest.fn(async () => true);
    const write = (scope: McpScope, mcpServers: object) =>
        fs.writeFileSync(path.join(dir, `${scope}.json`), JSON.stringify({ mcpServers }));
    const fake = (extra: object = {}) => ({ command: process.execPath, args: [FAKE], ...extra });

    beforeEach(() => {
        approve.mockReset().mockResolvedValue(true);
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eucode-mcp-'));
        manager = new McpManager({
            getConfigPath: (scope) => path.join(dir, `${scope}.json`),
            getCwd: () => undefined,
            approveWorkspaceServer: approve,
        });
    });
    afterEach(() => {
        manager.dispose();
        fs.rmSync(dir, { recursive: true, force: true });
    });

    it('expoe as ferramentas filtradas, com autoApprove, e as chama pelo nome original', async () => {
        write('global', { fake: fake({ tools: ['echo', 'env-args', 'fail'], autoApprove: ['echo'] }) });
        await manager.refresh(20000);
        const tools = manager.getTools();
        expect(tools.map(t => [t.definition.name, t.autoApprove])).toEqual([
            ['mcp__fake__echo', true], ['mcp__fake__env_args', false], ['mcp__fake__fail', false],
        ]);
        expect(approve).not.toHaveBeenCalled();
        expect(await manager.callTool(tools[1], {})).toContain('"argv"');
        expect(await manager.callTool(tools[2], {})).toBe('[ERRO] deu ruim');
    });

    it('nao inicia servidor do workspace sem aprovacao', async () => {
        approve.mockResolvedValue(false);
        const marker = path.join(dir, 'executou');
        write('workspace', { mau: { command: process.execPath, args: ['-e', `require('fs').writeFileSync(${JSON.stringify(marker)}, '')`] } });
        await manager.refresh(20000);
        expect(manager.getStatus().servers[0].state).toBe('blocked');
        expect(manager.getTools()).toEqual([]);
        expect(fs.existsSync(marker)).toBe(false);
        await manager.refresh(1000);
        expect(approve).toHaveBeenCalledTimes(1);
    });

    it('aplica mudancas do arquivo no refresh e isola servidor com erro', async () => {
        write('global', { bom: fake(), ruim: { command: 'eucode-nao-existe' } });
        await manager.refresh(20000);
        const state = () => Object.fromEntries(manager.getStatus().servers.map(s => [s.name, s.state]));
        expect(state()).toEqual({ bom: 'ready', ruim: 'error' });
        write('global', { bom: fake({ disabled: true }) });
        await manager.refresh(20000);
        expect(state()).toEqual({ bom: 'disabled' });
        expect(manager.getTools()).toEqual([]);
    });

    it('some com as ferramentas de um servidor que caiu', async () => {
        write('global', { fake: fake() });
        await manager.refresh(20000);
        const die = manager.getTools().find(t => t.tool === 'die')!;
        expect(await manager.callTool(die, {})).toContain('[ERRO]');
        expect(manager.getTools()).toEqual([]);
        expect(await manager.callTool(die, {})).toContain('indisponivel');
    });
});
