"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.McpPanel = void 0;
const vscode = __importStar(require("vscode"));
const mcp_manager_1 = require("./mcp-manager");
const mcp_config_store_1 = require("./mcp-config-store");
const mcp_catalog_1 = require("./mcp-catalog");
// Lado do host da tela "Servidores MCP" do chat.
class McpPanel {
    constructor(deps) {
        this.deps = deps;
        this.known = new Map(mcp_catalog_1.FEATURED.map(e => [e.id, e]));
    }
    state() {
        return {
            command: 'mcp_state',
            ...this.deps.manager.getStatus(),
            featured: mcp_catalog_1.FEATURED,
            hasWorkspace: this.deps.getConfigPath('workspace') !== null,
        };
    }
    async handle(message, post) {
        const scope = message.scope === 'workspace' ? 'workspace' : 'global';
        try {
            switch (message.command) {
                case 'mcp_open':
                    await this.deps.manager.refresh();
                    post(this.state());
                    return;
                case 'mcp_restart':
                    await this.deps.manager.restart();
                    return;
                case 'mcp_log':
                    this.deps.showLog();
                    return;
                case 'mcp_open_config':
                    await this.deps.openConfig(scope);
                    return;
                case 'mcp_toggle':
                    (0, mcp_config_store_1.setServerDisabled)(this.file(scope), String(message.name), message.disabled === true);
                    await this.deps.manager.refresh();
                    return;
                case 'mcp_remove':
                    await this.remove(scope, String(message.name));
                    return;
                case 'mcp_add': {
                    await this.add(scope, this.fromForm(message));
                    post({ command: 'mcp_saved' });
                    return;
                }
                case 'mcp_install': {
                    const entry = this.known.get(String(message.id));
                    if (!entry) {
                        throw new Error('Item da loja nao encontrado. Pesquise de novo.');
                    }
                    const { config, secretKeys } = (0, mcp_catalog_1.buildConfig)(entry, message.values ?? {});
                    await this.add(scope, { [String(message.name).trim()]: config }, secretKeys);
                    post({ command: 'mcp_saved' });
                    return;
                }
                case 'mcp_search': {
                    const result = await (0, mcp_catalog_1.searchRegistry)(String(message.query ?? ''), message.cursor);
                    result.entries.forEach(e => this.known.set(e.id, e));
                    post({ command: 'mcp_search_result', seq: message.seq, append: !!message.cursor, ...result });
                    return;
                }
            }
        }
        catch (e) {
            const error = e instanceof Error ? e.message : String(e);
            post(message.command === 'mcp_search'
                ? { command: 'mcp_search_result', seq: message.seq, append: !!message.cursor, entries: [], error: `Nao foi possivel pesquisar: ${error}` }
                : { command: 'mcp_error', error });
        }
    }
    file(scope) {
        const file = this.deps.getConfigPath(scope);
        if (!file) {
            throw new Error('Abra uma pasta para usar servidores do projeto.');
        }
        return file;
    }
    fromForm(m) {
        if (m.kind === 'json') {
            return (0, mcp_config_store_1.parseSnippet)(String(m.json ?? ''));
        }
        const name = String(m.name ?? '').trim();
        if (!name) {
            throw new Error('Informe um nome.');
        }
        if (m.kind === 'http') {
            const headers = (0, mcp_config_store_1.parsePairs)(String(m.headers ?? ''), ':');
            return { [name]: { url: String(m.url ?? '').trim(), ...(Object.keys(headers).length ? { headers } : {}) } };
        }
        const [command, ...args] = (0, mcp_config_store_1.splitCommandLine)(String(m.commandLine ?? ''));
        if (!command) {
            throw new Error('Informe o comando.');
        }
        const env = (0, mcp_config_store_1.parsePairs)(String(m.env ?? ''), '=');
        return { [name]: { command, args, ...(Object.keys(env).length ? { env } : {}) } };
    }
    async add(scope, servers, knownSecrets = []) {
        const file = this.file(scope);
        const clean = {};
        const secrets = {};
        for (const [name, config] of Object.entries(servers)) {
            const r = (0, mcp_config_store_1.extractSecrets)(name, config, knownSecrets);
            clean[name] = r.config;
            Object.assign(secrets, r.secrets);
        }
        // Valida e grava o arquivo antes: se o nome ja existe, nao pode sobrescrever
        // o segredo do servidor atual.
        (0, mcp_config_store_1.addServers)(file, clean);
        for (const [id, value] of Object.entries(secrets)) {
            await this.deps.storeSecret(scope, id, value);
        }
        if (scope === 'workspace') {
            for (const entry of (0, mcp_manager_1.parseMcpConfig)(JSON.stringify({ mcpServers: clean }), scope).servers) {
                await this.deps.trustWorkspaceServer(entry);
            }
        }
        await this.deps.manager.refresh();
    }
    async remove(scope, name) {
        const file = this.file(scope);
        const choice = await vscode.window.showWarningMessage(`Remover o servidor MCP "${name}"?`, { modal: true, detail: 'A configuracao e as chaves guardadas dele serao apagadas.' }, 'Remover');
        if (choice !== 'Remover') {
            return;
        }
        const removed = (0, mcp_config_store_1.removeServer)(file, name);
        for (const id of (0, mcp_config_store_1.secretIds)(removed)) {
            // So os segredos do proprio servidor: outro pode citar o mesmo id.
            if (id.startsWith(`${name}/`)) {
                await this.deps.deleteSecret(scope, id);
            }
        }
        await this.deps.manager.refresh();
    }
}
exports.McpPanel = McpPanel;
