import * as vscode from 'vscode';
import { McpManager, McpScope, McpServerEntry, parseMcpConfig } from './mcp-manager';
import { McpServerConfig } from './mcp-client';
import { addServers, extractSecrets, parsePairs, parseSnippet, removeServer, secretIds, setServerDisabled, splitCommandLine } from './mcp-config-store';
import { buildConfig, CatalogEntry, FEATURED, searchRegistry } from './mcp-catalog';

export interface McpPanelDeps {
    manager: McpManager;
    getConfigPath: (scope: McpScope) => string | null;
    // Marca como confiavel um servidor do workspace que o proprio usuario cadastrou.
    trustWorkspaceServer: (entry: McpServerEntry) => Promise<void>;
    storeSecret: (scope: McpScope, id: string, value: string) => Thenable<void>;
    deleteSecret: (scope: McpScope, id: string) => Thenable<void>;
    openConfig: (scope: McpScope) => Promise<void>;
    showLog: () => void;
}

// Lado do host da tela "Servidores MCP" do chat.
export class McpPanel {
    private readonly known = new Map<string, CatalogEntry>(FEATURED.map(e => [e.id, e]));

    constructor(private readonly deps: McpPanelDeps) {}

    state(): Record<string, unknown> {
        return {
            command: 'mcp_state',
            ...this.deps.manager.getStatus(),
            featured: FEATURED,
            hasWorkspace: this.deps.getConfigPath('workspace') !== null,
        };
    }

    async handle(message: any, post: (m: Record<string, unknown>) => void): Promise<void> {
        const scope: McpScope = message.scope === 'workspace' ? 'workspace' : 'global';
        try {
            switch (message.command) {
                case 'mcp_open':
                    await this.deps.manager.refresh();
                    post(this.state());
                    return;
                case 'mcp_restart':
                    await this.deps.manager.restart();
                    return;
                case 'mcp_log': this.deps.showLog(); return;
                case 'mcp_open_config': await this.deps.openConfig(scope); return;
                case 'mcp_toggle':
                    setServerDisabled(this.file(scope), String(message.name), message.disabled === true);
                    await this.deps.manager.refresh();
                    return;
                case 'mcp_remove': await this.remove(scope, String(message.name)); return;
                case 'mcp_add': {
                    await this.add(scope, this.fromForm(message));
                    post({ command: 'mcp_saved' });
                    return;
                }
                case 'mcp_install': {
                    const entry = this.known.get(String(message.id));
                    if (!entry) { throw new Error('Item da loja nao encontrado. Pesquise de novo.'); }
                    const { config, secretKeys } = buildConfig(entry, message.values ?? {});
                    await this.add(scope, { [String(message.name).trim()]: config }, secretKeys);
                    post({ command: 'mcp_saved' });
                    return;
                }
                case 'mcp_search': {
                    const result = await searchRegistry(String(message.query ?? ''), message.cursor);
                    result.entries.forEach(e => this.known.set(e.id, e));
                    post({ command: 'mcp_search_result', seq: message.seq, append: !!message.cursor, ...result });
                    return;
                }
            }
        } catch (e) {
            const error = e instanceof Error ? e.message : String(e);
            post(message.command === 'mcp_search'
                ? { command: 'mcp_search_result', seq: message.seq, append: !!message.cursor, entries: [], error: `Nao foi possivel pesquisar: ${error}` }
                : { command: 'mcp_error', error });
        }
    }

    private file(scope: McpScope): string {
        const file = this.deps.getConfigPath(scope);
        if (!file) { throw new Error('Abra uma pasta para usar servidores do projeto.'); }
        return file;
    }

    private fromForm(m: any): Record<string, McpServerConfig> {
        if (m.kind === 'json') { return parseSnippet(String(m.json ?? '')); }
        const name = String(m.name ?? '').trim();
        if (!name) { throw new Error('Informe um nome.'); }
        if (m.kind === 'http') {
            const headers = parsePairs(String(m.headers ?? ''), ':');
            return { [name]: { url: String(m.url ?? '').trim(), ...(Object.keys(headers).length ? { headers } : {}) } };
        }
        const [command, ...args] = splitCommandLine(String(m.commandLine ?? ''));
        if (!command) { throw new Error('Informe o comando.'); }
        const env = parsePairs(String(m.env ?? ''), '=');
        return { [name]: { command, args, ...(Object.keys(env).length ? { env } : {}) } };
    }

    private async add(scope: McpScope, servers: Record<string, McpServerConfig>, knownSecrets: string[] = []): Promise<void> {
        const file = this.file(scope);
        const clean: Record<string, McpServerConfig> = {};
        const secrets: Record<string, string> = {};
        for (const [name, config] of Object.entries(servers)) {
            const r = extractSecrets(name, config, knownSecrets);
            clean[name] = r.config;
            Object.assign(secrets, r.secrets);
        }
        // Valida e grava o arquivo antes: se o nome ja existe, nao pode sobrescrever
        // o segredo do servidor atual.
        addServers(file, clean);
        for (const [id, value] of Object.entries(secrets)) { await this.deps.storeSecret(scope, id, value); }
        if (scope === 'workspace') {
            for (const entry of parseMcpConfig(JSON.stringify({ mcpServers: clean }), scope).servers) { await this.deps.trustWorkspaceServer(entry); }
        }
        await this.deps.manager.refresh();
    }

    private async remove(scope: McpScope, name: string): Promise<void> {
        const file = this.file(scope);
        const choice = await vscode.window.showWarningMessage(
            `Remover o servidor MCP "${name}"?`,
            { modal: true, detail: 'A configuracao e as chaves guardadas dele serao apagadas.' },
            'Remover'
        );
        if (choice !== 'Remover') { return; }
        const removed = removeServer(file, name);
        for (const id of secretIds(removed)) {
            // So os segredos do proprio servidor: outro pode citar o mesmo id.
            if (id.startsWith(`${name}/`)) { await this.deps.deleteSecret(scope, id); }
        }
        await this.deps.manager.refresh();
    }
}
