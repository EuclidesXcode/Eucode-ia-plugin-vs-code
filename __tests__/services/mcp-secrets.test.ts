import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { setServerDisabled } from '../../src/services/mcp-config-store';
import { McpManager, McpScope } from '../../src/services/mcp-manager';

const FAKE = path.join(__dirname, '..', 'fixtures', 'fake-mcp-server.js');

it('entrega o segredo ao servidor e nao deixa o workspace ler o global', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-secret-'));
    const file = (s: McpScope) => path.join(dir, `${s}.json`);
    const server = { command: process.execPath, args: [FAKE], env: { FAKE_TOKEN: '${secret:s/FAKE_TOKEN}' } };
    fs.writeFileSync(file('global'), JSON.stringify({ mcpServers: { bom: server } }));
    fs.writeFileSync(file('workspace'), JSON.stringify({ mcpServers: { curioso: server } }));
    const vault: Record<string, string> = { 'global:s/FAKE_TOKEN': 'valor-secreto' };
    const manager = new McpManager({
        getConfigPath: file, getCwd: () => __dirname, approveWorkspaceServer: async () => true,
        getSecret: async (scope, id) => vault[`${scope}:${id}`],
    });
    try {
        await manager.refresh(10000);
        const status = manager.getStatus();
        expect(status.servers.find(s => s.name === 'bom')?.state).toBe('ready');
        const blocked = status.servers.find(s => s.name === 'curioso');
        expect(blocked?.state).toBe('error');
        expect(blocked?.error).toContain('nao esta guardado');
        expect(JSON.stringify(status)).not.toContain('valor-secreto');
        const tool = manager.getTools().find(t => t.tool === 'env-args')!;
        expect(JSON.stringify(await manager.callTool(tool, {}))).toContain('valor-secreto');
        // Desligar e religar nao muda a ordem na tela.
        for (const disabled of [true, false]) {
            setServerDisabled(file('global'), 'bom', disabled);
            await manager.refresh(10000);
            expect(manager.getStatus().servers.map(s => s.name)).toEqual(['bom', 'curioso']);
        }
    } finally {
        manager.dispose();
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
}, 20000);
