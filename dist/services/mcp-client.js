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
exports.McpClient = void 0;
exports.expandEnv = expandEnv;
exports.spawnServer = spawnServer;
exports.killTree = killTree;
exports.renderToolResult = renderToolResult;
const child_process_1 = require("child_process");
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const shell_tools_1 = require("../tools/shell-tools");
// Cliente MCP (Model Context Protocol) minimo: so o que o agente usa —
// handshake, tools/list e tools/call — sobre stdio e Streamable HTTP.
// Escrito a mao, sem o SDK oficial, porque o plugin nao tem nenhuma dependencia
// em runtime e o SDK traria express, hono, zod e outras para dentro do vsix.
const PROTOCOL_VERSION = '2025-06-18';
const SUPPORTED_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const MAX_TOOL_PAGES = 20;
function errorMessage(e) {
    const err = e;
    if (!err?.message) {
        return String(e);
    }
    // fetch esconde o motivo real (ECONNREFUSED...) em `cause`.
    const cause = err.cause?.code || err.cause?.message;
    return cause ? `${err.message} (${cause})` : err.message;
}
// Troca ${env:NOME} pelo valor da variavel, para o segredo nao precisar morar
// no arquivo de configuracao. Variavel ausente e erro: seguir com string vazia
// viraria um 401 dificil de entender.
function expandEnv(value, env) {
    return value.replace(/\$\{env:([A-Za-z_][A-Za-z0-9_]*)\}/g, (_m, name) => {
        const found = env[name];
        if (found === undefined) {
            throw new Error(`variavel de ambiente "${name}" nao definida`);
        }
        return found;
    });
}
function expandRecord(record, env) {
    const out = {};
    for (const [k, v] of Object.entries(record ?? {})) {
        out[k] = expandEnv(v, env);
    }
    return out;
}
// ── Windows ────────────────────────────────────────────────────────────────
// `npx`, `uvx` etc. sao .cmd no Windows, e o Node recusa spawn de .cmd sem
// shell. Resolvemos o executavel no PATH e, so quando e .cmd/.bat, passamos
// pelo cmd.exe com os argumentos escapados (mesma tecnica do cross-spawn).
function resolveWindowsCommand(command, cwd, env) {
    const exts = (env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean);
    const hasKnownExt = exts.some(e => command.toLowerCase().endsWith(e.toLowerCase()));
    const names = hasKnownExt ? [command] : exts.map(e => command + e);
    const pathVar = env.PATH ?? env.Path ?? '';
    const dirs = /[\\/]/.test(command) ? [cwd] : pathVar.split(';').filter(Boolean);
    for (const dir of dirs) {
        for (const name of names) {
            const full = path.resolve(dir, name);
            try {
                if (fs.statSync(full).isFile()) {
                    return full;
                }
            }
            catch { /* proximo */ }
        }
    }
    return command;
}
function escapeCmdMeta(value) {
    return value.replace(/([()\][%!^"`<>&|;, *?])/g, '^$1');
}
function escapeCmdArg(value) {
    const quoted = `"${value.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, '$1$1')}"`;
    // Duas vezes: o cmd.exe interpreta a linha uma vez e o .cmd reexpande %*.
    return escapeCmdMeta(escapeCmdMeta(quoted));
}
function spawnServer(command, args, cwd, env) {
    const base = { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true };
    if (process.platform !== 'win32') {
        // Grupo proprio, para encerrar tambem os netos (npx → node).
        return (0, child_process_1.spawn)(command, args, { ...base, detached: true });
    }
    const resolved = resolveWindowsCommand(command, cwd, env);
    if (!/\.(cmd|bat)$/i.test(resolved)) {
        return (0, child_process_1.spawn)(resolved, args, base);
    }
    const line = [escapeCmdMeta(resolved), ...args.map(escapeCmdArg)].join(' ');
    return (0, child_process_1.spawn)(env.ComSpec || env.COMSPEC || 'cmd.exe', ['/d', '/s', '/c', `"${line}"`], {
        ...base, windowsVerbatimArguments: true,
    });
}
function killTree(child) {
    if (!child.pid || child.exitCode !== null || child.signalCode !== null) {
        return;
    }
    if (process.platform === 'win32') {
        (0, child_process_1.spawn)('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
            .on('error', () => child.kill());
        return;
    }
    try {
        process.kill(-child.pid, 'SIGTERM');
    }
    catch {
        child.kill('SIGTERM');
    }
}
class StdioTransport {
    constructor(config, options, onMessage, onClose) {
        this.config = config;
        this.options = options;
        this.onMessage = onMessage;
        this.onClose = onClose;
        this.child = null;
        this.closed = false;
    }
    async start() {
        const baseEnv = await (0, shell_tools_1.buildCommandEnv)();
        if (this.closed) {
            throw new Error('conexao encerrada');
        }
        const env = { ...baseEnv, ...expandRecord(this.config.env, baseEnv) };
        const args = (this.config.args ?? []).map(a => expandEnv(a, baseEnv));
        const cwd = path.resolve(this.options.defaultCwd || process.cwd(), this.config.cwd || '.');
        const child = spawnServer(this.config.command, args, cwd, env);
        this.child = child;
        let lastStderr = '';
        child.stderr.setEncoding('utf8');
        child.stderr.on('data', (chunk) => {
            lastStderr = (lastStderr + chunk).slice(-400);
            this.options.log?.(chunk.trimEnd());
        });
        let buffer = '';
        child.stdout.setEncoding('utf8');
        child.stdout.on('data', (chunk) => {
            buffer += chunk;
            let nl;
            while ((nl = buffer.indexOf('\n')) >= 0) {
                const line = buffer.slice(0, nl).trim();
                buffer = buffer.slice(nl + 1);
                if (!line) {
                    continue;
                }
                let parsed;
                try {
                    parsed = JSON.parse(line);
                }
                catch {
                    // Servidor imprimindo log no stdout: fora do protocolo, mas comum.
                    this.options.log?.(line);
                    continue;
                }
                this.onMessage(parsed);
            }
        });
        // Escrever num processo que ja morreu emite EPIPE aqui; o 'close' abaixo
        // e quem reporta a queda.
        child.stdin.on('error', () => { });
        child.on('error', (e) => this.onClose(`nao foi possivel iniciar "${this.config.command}": ${e.message}`));
        child.on('close', (code) => {
            const detail = lastStderr.trim();
            this.onClose(`processo encerrou (codigo ${code ?? 'desconhecido'})${detail ? `: ${detail}` : ''}`);
        });
    }
    async send(message) {
        if (!this.child?.stdin?.writable) {
            throw new Error('servidor nao esta em execucao');
        }
        this.child.stdin.write(JSON.stringify(message) + '\n');
    }
    setProtocolVersion() { }
    close() {
        this.closed = true;
        if (!this.child) {
            return;
        }
        this.child.stdin?.end();
        killTree(this.child);
    }
}
class SessionExpiredError extends Error {
}
class HttpTransport {
    constructor(config, onMessage) {
        this.config = config;
        this.onMessage = onMessage;
        this.url = '';
        this.headers = {};
        this.sessionId = null;
        this.protocolVersion = null;
        this.closing = new AbortController();
    }
    async start() {
        const env = await (0, shell_tools_1.buildCommandEnv)();
        this.url = expandEnv(this.config.url, env);
        this.headers = expandRecord(this.config.headers, env);
    }
    buildHeaders() {
        return {
            ...this.headers,
            ...(this.sessionId ? { 'Mcp-Session-Id': this.sessionId } : {}),
            ...(this.protocolVersion ? { 'MCP-Protocol-Version': this.protocolVersion } : {}),
        };
    }
    async send(message, signal) {
        const signals = signal ? [signal, this.closing.signal] : [this.closing.signal];
        const abort = new AbortController();
        const onAbort = () => abort.abort();
        for (const s of signals) {
            if (s.aborted) {
                abort.abort();
            }
            s.addEventListener('abort', onAbort, { once: true });
        }
        try {
            const res = await fetch(this.url, {
                method: 'POST',
                headers: {
                    ...this.buildHeaders(),
                    'Content-Type': 'application/json',
                    'Accept': 'application/json, text/event-stream',
                },
                body: JSON.stringify(message),
                // Nao seguir: os cabecalhos configurados (tokens) iriam junto
                // para um destino que o usuario nao escolheu.
                redirect: 'manual',
                signal: abort.signal,
            });
            if (res.status >= 300 && res.status < 400) {
                throw new Error(`o servidor redirecionou para ${res.headers.get('location') ?? 'outro endereco'}; use a URL final na configuracao`);
            }
            if (res.status === 404 && this.sessionId) {
                this.sessionId = null;
                throw new SessionExpiredError('sessao MCP expirou');
            }
            if (!res.ok) {
                const body = (await res.text().catch(() => '')).slice(0, 200);
                throw new Error(`HTTP ${res.status}${body ? `: ${body}` : ''}`);
            }
            this.sessionId = res.headers.get('mcp-session-id') ?? this.sessionId;
            if ((res.headers.get('content-type') ?? '').includes('text/event-stream')) {
                await this.readEventStream(res, message.id);
                return;
            }
            const text = await res.text();
            if (text.trim() && message.id !== undefined) {
                this.dispatch(JSON.parse(text));
            }
        }
        finally {
            for (const s of signals) {
                s.removeEventListener('abort', onAbort);
            }
        }
    }
    dispatch(parsed) {
        for (const m of Array.isArray(parsed) ? parsed : [parsed]) {
            this.onMessage(m);
        }
    }
    // Le ate chegar a resposta do pedido: alguns servidores deixam o stream aberto.
    async readEventStream(res, requestId) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let data = [];
        for (;;) {
            const { done, value } = await reader.read();
            buffer += done ? decoder.decode() + '\n\n' : decoder.decode(value, { stream: true });
            let nl;
            while ((nl = buffer.indexOf('\n')) >= 0) {
                const line = buffer.slice(0, nl).replace(/\r$/, '');
                buffer = buffer.slice(nl + 1);
                if (line.startsWith('data:')) {
                    data.push(line.slice(5).replace(/^ /, ''));
                    continue;
                }
                if (line !== '' || data.length === 0) {
                    continue;
                }
                const payload = data.join('\n');
                data = [];
                if (!payload.trim()) {
                    continue;
                }
                const parsed = JSON.parse(payload);
                this.dispatch(parsed);
                const list = Array.isArray(parsed) ? parsed : [parsed];
                if (list.some(m => m.id === requestId && !m.method)) {
                    reader.cancel().catch(() => { });
                    return;
                }
            }
            if (done) {
                return;
            }
        }
    }
    setProtocolVersion(version) { this.protocolVersion = version; }
    close() {
        this.closing.abort();
        if (this.sessionId) {
            fetch(this.url, { method: 'DELETE', headers: this.buildHeaders(), redirect: 'manual' })
                .catch(() => { });
        }
    }
}
class McpClient {
    constructor(config, options = {}) {
        this.config = config;
        this.options = options;
        this.nextId = 1;
        this.closed = false;
        this.pending = new Map();
        const onMessage = (m) => this.handleMessage(m);
        this.transport = config.url
            ? new HttpTransport(config, onMessage)
            : new StdioTransport(config, options, onMessage, (reason) => this.handleClose(reason));
    }
    async connect(timeoutMs = 60000) {
        try {
            await this.transport.start();
            await this.initialize(timeoutMs);
        }
        catch (e) {
            this.close();
            throw new Error(errorMessage(e));
        }
    }
    async initialize(timeoutMs) {
        const result = await this.request('initialize', {
            protocolVersion: PROTOCOL_VERSION,
            capabilities: {},
            clientInfo: { name: 'eucode-ia', version: '1.0.0' },
        }, timeoutMs);
        const version = String(result?.protocolVersion ?? '');
        if (!SUPPORTED_VERSIONS.includes(version)) {
            throw new Error(`versao de protocolo nao suportada: "${version}"`);
        }
        this.transport.setProtocolVersion(version);
        await this.transport.send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    }
    async listTools(timeoutMs = 30000) {
        const tools = [];
        let cursor;
        for (let page = 0; page < MAX_TOOL_PAGES; page++) {
            const result = await this.request('tools/list', cursor ? { cursor } : {}, timeoutMs);
            tools.push(...(Array.isArray(result?.tools) ? result.tools : []));
            cursor = result?.nextCursor;
            if (!cursor) {
                break;
            }
        }
        return tools.filter(t => typeof t?.name === 'string' && t.name.length > 0);
    }
    async callTool(name, args, signal) {
        const timeoutMs = this.config.timeoutMs ?? 120000;
        const params = { name, arguments: args };
        let result;
        try {
            result = await this.request('tools/call', params, timeoutMs, signal);
        }
        catch (e) {
            // 404 com sessao: o servidor reiniciou e NAO processou o pedido, entao
            // repetir apos um novo handshake e seguro. Nenhum outro erro e repetido,
            // porque a ferramenta pode ja ter tido efeito.
            if (!(e instanceof SessionExpiredError)) {
                throw new Error(errorMessage(e));
            }
            await this.initialize(30000);
            result = await this.request('tools/call', params, timeoutMs, signal);
        }
        return { text: renderToolResult(result), isError: result?.isError === true };
    }
    request(method, params, timeoutMs, signal) {
        if (this.closed) {
            return Promise.reject(new Error('conexao encerrada'));
        }
        const id = this.nextId++;
        return new Promise((resolve, reject) => {
            const http = new AbortController();
            const cleanup = () => {
                clearTimeout(timer);
                signal?.removeEventListener('abort', onAbort);
                this.pending.delete(id);
            };
            const cancel = (reason) => {
                if (!this.pending.has(id)) {
                    return;
                }
                cleanup();
                http.abort();
                reject(new Error(reason));
                if (method !== 'initialize' && !this.closed) {
                    this.transport.send({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: id, reason } })
                        .catch(() => { });
                }
            };
            const onAbort = () => cancel('cancelado pelo usuario');
            const timer = setTimeout(() => cancel(`sem resposta em ${Math.round(timeoutMs / 1000)}s`), timeoutMs);
            this.pending.set(id, {
                resolve: (v) => { cleanup(); resolve(v); },
                reject: (e) => { cleanup(); reject(e); },
            });
            if (signal?.aborted) {
                onAbort();
                return;
            }
            signal?.addEventListener('abort', onAbort, { once: true });
            this.transport.send({ jsonrpc: '2.0', id, method, params }, http.signal).then(() => {
                if (this.config.url) {
                    this.pending.get(id)?.reject(new Error('o servidor encerrou a resposta sem resultado'));
                }
            }, (e) => this.pending.get(id)?.reject(e instanceof SessionExpiredError ? e : new Error(errorMessage(e))));
        });
    }
    handleMessage(m) {
        if (!m || typeof m !== 'object') {
            return;
        }
        if (m.method) {
            if (m.id !== undefined && m.id !== null) {
                // Pedido do servidor. Nao anunciamos sampling/roots/elicitation.
                const reply = m.method === 'ping'
                    ? { jsonrpc: '2.0', id: m.id, result: {} }
                    : { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Method not found' } };
                this.transport.send(reply).catch(() => { });
            }
            else if (m.method === 'notifications/tools/list_changed') {
                this.options.onToolsChanged?.();
            }
            return;
        }
        const waiting = this.pending.get(Number(m.id));
        if (!waiting) {
            return;
        }
        if (m.error) {
            waiting.reject(new Error(m.error.message || `erro ${m.error.code}`));
        }
        else {
            waiting.resolve(m.result);
        }
    }
    handleClose(reason) {
        if (this.closed) {
            return;
        }
        this.closed = true;
        for (const p of [...this.pending.values()]) {
            p.reject(new Error(reason));
        }
        this.options.onClose?.(reason);
    }
    close() {
        const wasClosed = this.closed;
        this.closed = true;
        for (const p of [...this.pending.values()]) {
            p.reject(new Error('conexao encerrada'));
        }
        if (!wasClosed || !this.config.url) {
            this.transport.close();
        }
    }
}
exports.McpClient = McpClient;
// Achata os blocos do resultado em texto, que e o que o loop entende.
function renderToolResult(result) {
    const parts = [];
    for (const block of Array.isArray(result?.content) ? result.content : []) {
        if (block?.type === 'text') {
            parts.push(String(block.text ?? ''));
        }
        else if (block?.type === 'resource' && typeof block.resource?.text === 'string') {
            parts.push(block.resource.text);
        }
        else if (block?.type === 'resource_link') {
            parts.push(`[recurso: ${block.uri}]`);
        }
        else if (block?.type) {
            parts.push(`[conteudo ${block.type}${block.mimeType ? ` ${block.mimeType}` : ''} omitido]`);
        }
    }
    if (parts.length === 0 && result?.structuredContent !== undefined) {
        parts.push(JSON.stringify(result.structuredContent));
    }
    return parts.join('\n').trim() || '[OK] Ferramenta executada sem saida.';
}
