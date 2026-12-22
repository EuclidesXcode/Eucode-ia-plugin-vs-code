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
exports.McpManager = exports.words = void 0;
exports.validateServer = validateServer;
exports.parseMcpConfig = parseMcpConfig;
exports.agentToolName = agentToolName;
exports.mentionsMcp = mentionsMcp;
exports.selectMcpTools = selectMcpTools;
const crypto = __importStar(require("crypto"));
const fs = __importStar(require("fs"));
const mcp_client_1 = require("./mcp-client");
const constants_1 = require("../utils/constants");
const RETRY_AFTER_MS = 30000;
const MAX_TOOL_NAME = 64;
const MAX_DESCRIPTION = 500;
const isStringArray = (v) => Array.isArray(v) && v.every(x => typeof x === 'string');
const isStringRecord = (v) => !!v && typeof v === 'object' && !Array.isArray(v) && Object.values(v).every(x => typeof x === 'string');
function validateServer(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return 'deve ser um objeto';
    }
    const hasCommand = typeof raw.command === 'string' && raw.command.trim() !== '';
    const hasUrl = typeof raw.url === 'string' && raw.url.trim() !== '';
    if (hasCommand === hasUrl) {
        return 'informe "command" (local) ou "url" (HTTP), e so um deles';
    }
    if (hasUrl && !/^(https?:\/\/|\$\{env:)/i.test(raw.url)) {
        return '"url" deve comecar com http:// ou https://';
    }
    if (raw.type === 'sse') {
        return 'transporte SSE antigo nao e suportado; use a URL Streamable HTTP (geralmente /mcp)';
    }
    for (const key of ['args', 'tools', 'autoApprove']) {
        if (raw[key] !== undefined && !isStringArray(raw[key])) {
            return `"${key}" deve ser uma lista de textos`;
        }
    }
    for (const key of ['env', 'headers']) {
        if (raw[key] !== undefined && !isStringRecord(raw[key])) {
            return `"${key}" deve ser um objeto de textos`;
        }
    }
    if (raw.cwd !== undefined && typeof raw.cwd !== 'string') {
        return '"cwd" deve ser texto';
    }
    if (raw.timeoutMs !== undefined && !(typeof raw.timeoutMs === 'number' && raw.timeoutMs > 0)) {
        return '"timeoutMs" deve ser um numero positivo';
    }
    return null;
}
function parseMcpConfig(text, scope) {
    let parsed;
    try {
        parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
    }
    catch (e) {
        return { servers: [], errors: [`mcp.json (${scope}) com JSON invalido: ${e instanceof Error ? e.message : String(e)}`] };
    }
    const map = parsed?.mcpServers;
    if (!map || typeof map !== 'object' || Array.isArray(map)) {
        return { servers: [], errors: [`mcp.json (${scope}) precisa de um objeto "mcpServers".`] };
    }
    const servers = [];
    const errors = [];
    for (const [name, raw] of Object.entries(map)) {
        const problem = validateServer(raw);
        if (problem) {
            errors.push(`Servidor MCP "${name}" (${scope}): ${problem}.`);
            continue;
        }
        const fingerprint = crypto.createHash('sha256').update(JSON.stringify([scope, name, raw])).digest('hex');
        servers.push({ name, scope, config: raw, fingerprint });
    }
    return { servers, errors };
}
const sanitizeName = (s) => s.replace(/[^A-Za-z0-9_]+/g, '_');
// Nome que o modelo ve: mcp__servidor__ferramenta, so [A-Za-z0-9_] e ate 64
// caracteres (limite das APIs OpenAI/Anthropic). `taken` resolve colisoes.
function agentToolName(server, tool, taken) {
    const full = `mcp__${sanitizeName(server)}__${sanitizeName(tool)}`;
    let name = full;
    if (name.length > MAX_TOOL_NAME || taken.has(name)) {
        const hash = crypto.createHash('sha256').update(`${server}\0${tool}`).digest('hex').slice(0, 8);
        name = `${full.slice(0, MAX_TOOL_NAME - 9)}_${hash}`;
    }
    taken.add(name);
    return name;
}
const words = (s, min = 3) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= min);
exports.words = words;
function mentionsMcp(prompt, tools) {
    const p = ` ${(0, exports.words)(prompt).join(' ')} `;
    return p.includes(' mcp ') || tools.some(t => {
        const server = (0, exports.words)(t.server).join(' ');
        return server !== '' && p.includes(` ${server} `);
    });
}
// Os schemas vao inteiros em TODA chamada ao modelo. Um servidor com 30
// ferramentas sozinho estoura a janela de um modelo local, entao, passando do
// orcamento, ficam as mais parecidas com o pedido. Cabendo, vao todas.
function selectMcpTools(tools, prompt, contextTokenBudget) {
    const limitChars = Math.max(1000, contextTokenBudget * 0.25) * constants_1.CHARS_PER_TOKEN;
    const size = (t) => JSON.stringify(t.definition).length;
    if (tools.reduce((acc, t) => acc + size(t), 0) <= limitChars) {
        return { selected: tools, hidden: 0 };
    }
    const promptWords = new Set((0, exports.words)(prompt));
    const score = (t) => {
        const hits = (s) => new Set((0, exports.words)(s).filter(w => promptWords.has(w))).size;
        return hits(t.server) * 5 + hits(t.tool) * 3 + hits(t.definition.description);
    };
    const ranked = tools.map((t, i) => ({ t, i, s: score(t) })).sort((a, b) => b.s - a.s || a.i - b.i);
    const keep = new Set();
    let used = 0;
    for (const { t } of ranked) {
        const c = size(t);
        if (used + c > limitChars) {
            continue;
        }
        keep.add(t);
        used += c;
    }
    return { selected: tools.filter(t => keep.has(t)), hidden: tools.length - keep.size };
}
function toDefinition(name, server, tool) {
    const { $schema: _ignored, ...schema } = (tool.inputSchema ?? {});
    const description = `[MCP ${server}] ${tool.description?.trim() || tool.name}`;
    return {
        name,
        description: description.length > MAX_DESCRIPTION ? `${description.slice(0, MAX_DESCRIPTION - 1)}…` : description,
        parameters: { ...schema, type: 'object', properties: schema.properties ?? {} },
    };
}
class McpManager {
    constructor(options) {
        this.options = options;
        this.running = new Map();
        this.configErrors = [];
        this.disposed = false;
    }
    readConfig() {
        const byName = new Map();
        this.configErrors = [];
        // Workspace por ultimo: no mesmo nome, o projeto vence o global.
        for (const scope of ['global', 'workspace']) {
            const file = this.options.getConfigPath(scope);
            if (!file || !fs.existsSync(file)) {
                continue;
            }
            try {
                const { servers, errors } = parseMcpConfig(fs.readFileSync(file, 'utf8'), scope);
                this.configErrors.push(...errors);
                for (const s of servers) {
                    byName.set(s.name, s);
                }
            }
            catch (e) {
                this.configErrors.push(`Nao foi possivel ler ${file}: ${e instanceof Error ? e.message : String(e)}`);
            }
        }
        return [...byName.values()];
    }
    // Relê a configuracao e aplica so a diferenca. Espera as conexoes por ate
    // `waitMs`; as lentas (npx baixando pacote, aprovacao pendente) seguem em
    // segundo plano e entram na proxima mensagem.
    async refresh(waitMs = 0) {
        if (this.disposed) {
            return;
        }
        const wanted = this.readConfig();
        const wantedByName = new Map(wanted.map(e => [e.name, e]));
        for (const [name, r] of this.running) {
            if (wantedByName.get(name)?.fingerprint !== r.entry.fingerprint) {
                this.stop(name);
            }
        }
        for (const entry of wanted) {
            const r = this.running.get(entry.name);
            const shouldRetry = r?.state === 'error' && Date.now() - r.failedAt > RETRY_AFTER_MS;
            if (!r || shouldRetry) {
                this.start(entry);
            }
        }
        this.options.onChange?.();
        const work = Promise.all([...this.running.values()].map(r => r.work));
        if (waitMs > 0) {
            let timer;
            await Promise.race([work, new Promise(res => { timer = setTimeout(res, waitMs); })]);
            clearTimeout(timer);
        }
    }
    async restart(waitMs = 0) {
        for (const name of [...this.running.keys()]) {
            this.stop(name);
        }
        await this.refresh(waitMs);
    }
    stop(name) {
        const r = this.running.get(name);
        this.running.delete(name);
        r?.client?.close();
    }
    start(entry) {
        const r = { entry, state: 'connecting', client: null, tools: [], failedAt: 0, work: Promise.resolve() };
        this.running.set(entry.name, r);
        if (entry.config.disabled) {
            r.state = 'disabled';
            return;
        }
        r.work = this.connect(r);
    }
    async resolveSecrets(entry) {
        const resolveIn = async (record) => {
            if (!record) {
                return undefined;
            }
            const out = {};
            for (const [key, value] of Object.entries(record)) {
                let resolved = value;
                for (const [placeholder, id] of value.matchAll(/\$\{secret:([^}]+)\}/g)) {
                    const found = await this.options.getSecret?.(entry.scope, id);
                    if (!found) {
                        throw new Error(`segredo "${id}" nao esta guardado nesta maquina; remova o servidor e adicione de novo`);
                    }
                    resolved = resolved.split(placeholder).join(found);
                }
                out[key] = resolved;
            }
            return out;
        };
        return { ...entry.config, env: await resolveIn(entry.config.env), headers: await resolveIn(entry.config.headers) };
    }
    isCurrent(r) {
        return !this.disposed && this.running.get(r.entry.name) === r;
    }
    async connect(r) {
        const { entry } = r;
        const log = (line) => this.options.log?.(`[${entry.name}] ${line}`);
        const fail = (reason) => {
            if (!this.isCurrent(r)) {
                return;
            }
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
            if (!this.isCurrent(r)) {
                return;
            }
            const config = await this.resolveSecrets(entry);
            if (!this.isCurrent(r)) {
                return;
            }
            const client = new mcp_client_1.McpClient(config, {
                defaultCwd: this.options.getCwd(),
                log,
                onClose: fail,
                onToolsChanged: () => {
                    client.listTools().then(t => { if (this.isCurrent(r)) {
                        r.tools = t;
                    } }, () => { });
                },
            });
            r.client = client;
            await client.connect();
            r.tools = await client.listTools();
            if (!this.isCurrent(r)) {
                client.close();
                return;
            }
            r.state = 'ready';
            log(`conectado, ${r.tools.length} ferramentas`);
            this.options.onChange?.();
        }
        catch (e) {
            r.client?.close();
            fail(e instanceof Error ? e.message : String(e));
        }
    }
    getTools() {
        const taken = new Set();
        const out = [];
        for (const r of this.running.values()) {
            if (r.state !== 'ready') {
                continue;
            }
            const { name: server, config } = r.entry;
            for (const tool of r.tools) {
                if (config.tools && !config.tools.includes(tool.name)) {
                    continue;
                }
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
    async callTool(tool, args, signal) {
        const r = this.running.get(tool.server);
        if (!r?.client || r.state !== 'ready') {
            return `[ERRO] Servidor MCP "${tool.server}" indisponivel${r?.error ? `: ${r.error}` : ''}.`;
        }
        try {
            const result = await r.client.callTool(tool.tool, args, signal);
            return result.isError ? `[ERRO] ${result.text}` : result.text;
        }
        catch (e) {
            return `[ERRO] ${tool.server}/${tool.tool}: ${e instanceof Error ? e.message : String(e)}`;
        }
    }
    getStatus() {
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
    dispose() {
        this.disposed = true;
        for (const name of [...this.running.keys()]) {
            this.stop(name);
        }
    }
}
exports.McpManager = McpManager;
