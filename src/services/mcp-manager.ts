import * as crypto from 'crypto';
import * as fs from 'fs';
import { ToolDefinition } from './api-client';
import { McpClient, McpRemoteTool, McpServerConfig } from './mcp-client';
import { CHARS_PER_TOKEN } from '../utils/constants';

export type McpScope = 'workspace' | 'global';

export interface McpServerEntry {
    name: string;
    scope: McpScope;
    config: McpServerConfig;
    // Identifica a definicao exata. Muda qualquer campo → nova aprovacao.
    fingerprint: string;
}

export type McpServerState = 'connecting' | 'ready' | 'error' | 'blocked' | 'disabled';

export interface McpServerStatus {
    name: string;
    scope: McpScope;
    state: McpServerState;
    toolCount: number;
    // Comando ou URL como esta no arquivo, sem expandir variaveis nem segredos.
    target: string;
    error?: string;
}

export interface McpAgentTool {
    definition: ToolDefinition;
    server: string;
    tool: string;
    autoApprove: boolean;
}

// O que o loop do agente enxerga. Separado do manager para poder ser simulado.
export interface McpToolProvider {
    getTools(): McpAgentTool[];
    callTool(tool: McpAgentTool, args: Record<string, unknown>, signal?: AbortSignal): Promise<string>;
}

export interface McpManagerOptions {
    // Caminhos lidos a cada refresh, entao editar o arquivo vale na mensagem seguinte.
    getConfigPath: (scope: McpScope) => string | null;
    getCwd: () => string | undefined;
    // Chamado antes de iniciar servidores vindos do WORKSPACE: o arquivo pode ter
    // chegado num repositorio clonado e "command" executa qualquer coisa.
    approveWorkspaceServer: (entry: McpServerEntry) => Promise<boolean>;
    // Resolve ${secret:id}. O escopo faz parte da busca: um mcp.json de projeto
    // clonado nao pode ler os segredos dos servidores globais.
    getSecret?: (scope: McpScope, id: string) => Thenable<string | undefined> | Promise<string | undefined>;
    onChange?: () => void;
    log?: (line: string) => void;
}

const RETRY_AFTER_MS = 30000;
const MAX_TOOL_NAME = 64;
const MAX_DESCRIPTION = 500;

const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every(x => typeof x === 'string');
const isStringRecord = (v: unknown): v is Record<string, string> =>
    !!v && typeof v === 'object' && !Array.isArray(v) && Object.values(v).every(x => typeof x === 'string');

export function validateServer(raw: any): string | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { return 'deve ser um objeto'; }
    const hasCommand = typeof raw.command === 'string' && raw.command.trim() !== '';
    const hasUrl = typeof raw.url === 'string' && raw.url.trim() !== '';
    if (hasCommand === hasUrl) { return 'informe "command" (local) ou "url" (HTTP), e so um deles'; }
    if (hasUrl && !/^(https?:\/\/|\$\{env:)/i.test(raw.url)) { return '"url" deve comecar com http:// ou https://'; }
    if (raw.type === 'sse') { return 'transporte SSE antigo nao e suportado; use a URL Streamable HTTP (geralmente /mcp)'; }
    for (const key of ['args', 'tools', 'autoApprove']) {
        if (raw[key] !== undefined && !isStringArray(raw[key])) { return `"${key}" deve ser uma lista de textos`; }
    }
    for (const key of ['env', 'headers']) {
        if (raw[key] !== undefined && !isStringRecord(raw[key])) { return `"${key}" deve ser um objeto de textos`; }
    }
    if (raw.cwd !== undefined && typeof raw.cwd !== 'string') { return '"cwd" deve ser texto'; }
    if (raw.timeoutMs !== undefined && !(typeof raw.timeoutMs === 'number' && raw.timeoutMs > 0)) { return '"timeoutMs" deve ser um numero positivo'; }
    return null;
}

export function parseMcpConfig(text: string, scope: McpScope): { servers: McpServerEntry[]; errors: string[] } {
    let parsed: any;
    try {
        parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
    } catch (e) {
        return { servers: [], errors: [`mcp.json (${scope}) com JSON invalido: ${e instanceof Error ? e.message : String(e)}`] };
    }
    const map = parsed?.mcpServers;
    if (!map || typeof map !== 'object' || Array.isArray(map)) {
        return { servers: [], errors: [`mcp.json (${scope}) precisa de um objeto "mcpServers".`] };
    }
    const servers: McpServerEntry[] = [];
    const errors: string[] = [];
    for (const [name, raw] of Object.entries(map)) {
        const problem = validateServer(raw);
        if (problem) { errors.push(`Servidor MCP "${name}" (${scope}): ${problem}.`); continue; }
        const fingerprint = crypto.createHash('sha256').update(JSON.stringify([scope, name, raw])).digest('hex');
        servers.push({ name, scope, config: raw as McpServerConfig, fingerprint });
    }
    return { servers, errors };
}

const sanitizeName = (s: string): string => s.replace(/[^A-Za-z0-9_]+/g, '_');

// Nome que o modelo ve: mcp__servidor__ferramenta, so [A-Za-z0-9_] e ate 64
// caracteres (limite das APIs OpenAI/Anthropic). `taken` resolve colisoes.
export function agentToolName(server: string, tool: string, taken: Set<string>): string {
    const full = `mcp__${sanitizeName(server)}__${sanitizeName(tool)}`;
    let name = full;
    if (name.length > MAX_TOOL_NAME || taken.has(name)) {
        const hash = crypto.createHash('sha256').update(`${server}\0${tool}`).digest('hex').slice(0, 8);
        name = `${full.slice(0, MAX_TOOL_NAME - 9)}_${hash}`;
    }
    taken.add(name);
    return name;
}

export const words = (s: string, min = 3): string[] =>
    s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= min);

export function mentionsMcp(prompt: string, tools: McpAgentTool[]): boolean {
    const p = ` ${words(prompt).join(' ')} `;
    return p.includes(' mcp ') || tools.some(t => {
        const server = words(t.server).join(' ');
        return server !== '' && p.includes(` ${server} `);
    });
}

// Os schemas vao inteiros em TODA chamada ao modelo. Um servidor com 30
// ferramentas sozinho estoura a janela de um modelo local, entao, passando do
// orcamento, ficam as mais parecidas com o pedido. Cabendo, vao todas.
export function selectMcpTools(tools: McpAgentTool[], prompt: string, contextTokenBudget: number): { selected: McpAgentTool[]; hidden: number } {
    const limitChars = Math.max(1000, contextTokenBudget * 0.25) * CHARS_PER_TOKEN;
    const size = (t: McpAgentTool) => JSON.stringify(t.definition).length;
    if (tools.reduce((acc, t) => acc + size(t), 0) <= limitChars) { return { selected: tools, hidden: 0 }; }

    const promptWords = new Set(words(prompt));
    const score = (t: McpAgentTool): number => {
        const hits = (s: string) => new Set(words(s).filter(w => promptWords.has(w))).size;
        return hits(t.server) * 5 + hits(t.tool) * 3 + hits(t.definition.description);
    };
    const ranked = tools.map((t, i) => ({ t, i, s: score(t) })).sort((a, b) => b.s - a.s || a.i - b.i);
    const keep = new Set<McpAgentTool>();
    let used = 0;
    for (const { t } of ranked) {
        const c = size(t);
        if (used + c > limitChars) { continue; }
        keep.add(t);
        used += c;
    }
    return { selected: tools.filter(t => keep.has(t)), hidden: tools.length - keep.size };
}

function toDefinition(name: string, server: string, tool: McpRemoteTool): ToolDefinition {
    const { $schema: _ignored, ...schema } = (tool.inputSchema ?? {}) as Record<string, unknown>;
    const description = `[MCP ${server}] ${tool.description?.trim() || tool.name}`;
    return {
        name,
        description: description.length > MAX_DESCRIPTION ? `${description.slice(0, MAX_DESCRIPTION - 1)}…` : description,
        parameters: { ...schema, type: 'object', properties: schema.properties ?? {} },
    };
}

interface Running {
    entry: McpServerEntry;
    state: McpServerState;
    client: McpClient | null;
    tools: McpRemoteTool[];
    error?: string;
    failedAt: number;
    work: Promise<void>;
}

export class McpManager implements McpToolProvider {
    private readonly running = new Map<string, Running>();
    private configErrors: string[] = [];
    private disposed = false;

    constructor(private readonly options: McpManagerOptions) {}

    private readConfig(): McpServerEntry[] {
        const byName = new Map<string, McpServerEntry>();
        this.configErrors = [];
        // Workspace por ultimo: no mesmo nome, o projeto vence o global.
        for (const scope of ['global', 'workspace'] as const) {
            const file = this.options.getConfigPath(scope);
            if (!file || !fs.existsSync(file)) { continue; }
            try {
                const { servers, errors } = parseMcpConfig(fs.readFileSync(file, 'utf8'), scope);
                this.configErrors.push(...errors);
                for (const s of servers) { byName.set(s.name, s); }
            } catch (e) {
                this.configErrors.push(`Nao foi possivel ler ${file}: ${e instanceof Error ? e.message : String(e)}`);
            }
        }
        return [...byName.values()];
    }

    // Relê a configuracao e aplica so a diferenca. Espera as conexoes por ate
    // `waitMs`; as lentas (npx baixando pacote, aprovacao pendente) seguem em
    // segundo plano e entram na proxima mensagem.
    async refresh(waitMs = 0): Promise<void> {
        if (this.disposed) { return; }
        const wanted = this.readConfig();
        const wantedByName = new Map(wanted.map(e => [e.name, e]));
        for (const [name, r] of this.running) {
            if (wantedByName.get(name)?.fingerprint !== r.entry.fingerprint) { this.stop(name); }
        }
        for (const entry of wanted) {
            const r = this.running.get(entry.name);
            const shouldRetry = r?.state === 'error' && Date.now() - r.failedAt > RETRY_AFTER_MS;
            if (!r || shouldRetry) { this.start(entry); }
        }
        this.options.onChange?.();
        const work = Promise.all([...this.running.values()].map(r => r.work));
        if (waitMs > 0) {
            let timer: NodeJS.Timeout | undefined;
            await Promise.race([work, new Promise<void>(res => { timer = setTimeout(res, waitMs); })]);
            clearTimeout(timer);
        }
    }

    async restart(waitMs = 0): Promise<void> {
        for (const name of [...this.running.keys()]) { this.stop(name); }
        await this.refresh(waitMs);
    }

    private stop(name: string): void {
        const r = this.running.get(name);
        this.running.delete(name);
        r?.client?.close();
    }

    private start(entry: McpServerEntry): void {
        const r: Running = { entry, state: 'connecting', client: null, tools: [], failedAt: 0, work: Promise.resolve() };
        this.running.set(entry.name, r);
        if (entry.config.disabled) { r.state = 'disabled'; return; }
        r.work = this.connect(r);
    }

    private async resolveSecrets(entry: McpServerEntry): Promise<McpServerConfig> {
        const resolveIn = async (record?: Record<string, string>) => {
            if (!record) { return undefined; }
            const out: Record<string, string> = {};
            for (const [key, value] of Object.entries(record)) {
                let resolved = value;
                for (const [placeholder, id] of value.matchAll(/\$\{secret:([^}]+)\}/g)) {
                    const found = await this.options.getSecret?.(entry.scope, id);
                    if (!found) { throw new Error(`segredo "${id}" nao esta guardado nesta maquina; remova o servidor e adicione de novo`); }
                    resolved = resolved.split(placeholder).join(found);
                }
                out[key] = resolved;
            }
            return out;
        };
        return { ...entry.config, env: await resolveIn(entry.config.env), headers: await resolveIn(entry.config.headers) };
    }

    private isCurrent(r: Running): boolean {
        return !this.disposed && this.running.get(r.entry.name) === r;
    }

    private async connect(r: Running): Promise<void> {
        const { entry } = r;
        const log = (line: string) => this.options.log?.(`[${entry.name}] ${line}`);
        const fail = (reason: string) => {
            if (!this.isCurrent(r)) { return; }
            r.state = 'error';
            r.error = reason;
            r.failedAt = Date.now();
            r.tools = [];
            log(`erro: ${reason}`);
            this.options.onChange?.();
        };
        try {
            if (entry.scope === 'workspace' && !(await this.options.approveWorkspaceServer(entry))) {
                r.state = 'blocked';
                this.options.onChange?.();
                return;
            }
            if (!this.isCurrent(r)) { return; }
            const config = await this.resolveSecrets(entry);
            if (!this.isCurrent(r)) { return; }
            const client = new McpClient(config, {
                defaultCwd: this.options.getCwd(),
                log,
                onClose: fail,
                onToolsChanged: () => {
                    client.listTools().then(t => { if (this.isCurrent(r)) { r.tools = t; } }, () => { /* mantem a lista atual */ });
                },
            });
            r.client = client;
            await client.connect();
            r.tools = await client.listTools();
            if (!this.isCurrent(r)) { client.close(); return; }
            r.state = 'ready';
            log(`conectado, ${r.tools.length} ferramentas`);
            this.options.onChange?.();
        } catch (e) {
            r.client?.close();
            fail(e instanceof Error ? e.message : String(e));
        }
    }

    getTools(): McpAgentTool[] {
        const taken = new Set<string>();
        const out: McpAgentTool[] = [];
        for (const r of this.running.values()) {
            if (r.state !== 'ready') { continue; }
            const { name: server, config } = r.entry;
            for (const tool of r.tools) {
                if (config.tools && !config.tools.includes(tool.name)) { continue; }
                out.push({
                    definition: toDefinition(agentToolName(server, tool.name, taken), server, tool),
                    server,
                    tool: tool.name,
                    autoApprove: !!config.autoApprove && (config.autoApprove.includes('*') || config.autoApprove.includes(tool.name)),
                });
            }
        }
        return out;
    }

    async callTool(tool: McpAgentTool, args: Record<string, unknown>, signal?: AbortSignal): Promise<string> {
        const r = this.running.get(tool.server);
        if (!r?.client || r.state !== 'ready') {
            return `[ERRO] Servidor MCP "${tool.server}" indisponivel${r?.error ? `: ${r.error}` : ''}.`;
        }
        try {
            const result = await r.client.callTool(tool.tool, args, signal);
            return result.isError ? `[ERRO] ${result.text}` : result.text;
        } catch (e) {
            return `[ERRO] ${tool.server}/${tool.tool}: ${e instanceof Error ? e.message : String(e)}`;
        }
    }

    getStatus(): { servers: McpServerStatus[]; errors: string[] } {
        return {
            // Ordem fixa: reiniciar um servidor o move no Map, e na tela o proximo
            // clique cairia em outro servidor.
            servers: [...this.running.values()].sort((a, b) => a.entry.name.localeCompare(b.entry.name)).map(r => ({
                name: r.entry.name, scope: r.entry.scope, state: r.state, toolCount: r.tools.length, error: r.error,
                target: r.entry.config.url ?? [r.entry.config.command, ...(r.entry.config.args ?? [])].join(' '),
            })),
            errors: [...this.configErrors],
        };
    }

    dispose(): void {
        this.disposed = true;
        for (const name of [...this.running.keys()]) { this.stop(name); }
    }
}
