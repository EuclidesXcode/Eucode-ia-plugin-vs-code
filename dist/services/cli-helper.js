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
exports.delegateTool = exports.DELEGATE = exports.cliPaused = void 0;
exports.detectCliHelpers = detectCliHelpers;
exports.runCliHelper = runCliHelper;
const fs = __importStar(require("fs"));
const os = __importStar(require("os"));
const path = __importStar(require("path"));
const mcp_client_1 = require("./mcp-client");
const shell_tools_1 = require("../tools/shell-tools");
const LABELS = { claude: 'Claude Code', codex: 'Codex' };
// Limite de uso da conta: nao adianta tentar de novo a cada mensagem.
const LIMIT_RE = /(usage|session|weekly|5-hour|opus|sonnet) limit|limit reached|hit your .{0,20}limit|rate.?limit|too many requests|\b429\b|quota|out of (credits|extra usage)|credit balance/i;
const PAUSE_MS = 30 * 60 * 1000;
const pausedUntil = new Map();
const cliPaused = (helper) => (pausedUntil.get(helper.command) ?? 0) > Date.now();
exports.cliPaused = cliPaused;
const TIMEOUT_MS = 45 * 60 * 1000; // agora ele tambem recebe tarefas inteiras
exports.DELEGATE = 'delegate_task';
const delegateTool = (label) => ({
    name: exports.DELEGATE,
    description: `Apoio do ${label} para uma parte grande demais: muda varios arquivos de uma vez, ou erro que resistiu a duas tentativas. O resto do trabalho e seu.`,
    parameters: {
        type: 'object',
        properties: {
            task: { type: 'string', description: 'O que fazer, com arquivos, regras e resultado esperado.' },
            cwd: { type: 'string', description: 'Opcional: pasta do projeto, quando houver mais de uma aberta.' },
        },
        required: ['task'],
    },
});
exports.delegateTool = delegateTool;
/** CLIs instalados. Olha tambem as pastas de instalacao, que o VS Code aberto pelo menu nem sempre tem no PATH. */
async function detectCliHelpers(env, home = os.homedir()) {
    const e = env ?? await (0, shell_tools_1.buildCommandEnv)();
    const win = process.platform === 'win32';
    const dirs = [
        ...(e.PATH ?? e.Path ?? '').split(path.delimiter),
        path.join(home, '.local', 'bin'),
        ...(win ? [path.join(home, 'AppData', 'Roaming', 'npm')] : [path.join(home, '.npm-global', 'bin')]),
    ].filter(d => path.isAbsolute(d));
    return ['claude', 'codex'].flatMap(name => {
        for (const dir of dirs) {
            for (const ext of win ? ['.exe', '.cmd'] : ['']) {
                const command = path.join(dir, name + ext);
                try {
                    if (fs.statSync(command).isFile()) {
                        return [{ name, label: LABELS[name], command }];
                    }
                }
                catch { /* proximo */ }
            }
        }
        return [];
    });
}
// So ferramentas de arquivo, presas a pasta do projeto: comandos continuam com o
// Eucode, que tem a propria aprovacao. Hooks, MCPs e configuracoes do projeto
// ficam de fora, porque o modo -p nao pergunta se a pasta e confiavel.
const ARGS = {
    claude: ['-p', '--output-format', 'stream-json', '--verbose', '--restricted', '--strict-mcp-config',
        '--tools', 'Read,Glob,Grep,Edit,Write', '--permission-mode', 'acceptEdits', '--permission-prompts', 'none',
        '--no-session-persistence', '--disallowedTools', 'Read(**/.env)', 'Read(**/.env.*)', 'Read(**/*.pem)', 'Read(**/*.key)'],
    codex: ['exec', '--json', '--sandbox', 'workspace-write', '--skip-git-repo-check', '-'],
};
async function runCliHelper(helper, prompt, cwd, opts = {}) {
    const env = { ...(opts.env ?? await (0, shell_tools_1.buildCommandEnv)()) };
    // Dentro do VS Code (ou de outra sessao do Claude) estas mudam o comportamento.
    for (const k of ['CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'ELECTRON_RUN_AS_NODE', 'NODE_OPTIONS']) {
        delete env[k];
    }
    return new Promise(resolve => {
        const files = new Set();
        let text = '', error = '', stderr = '', buffer = '', finished = false, settled = false;
        const child = (0, mcp_client_1.spawnServer)(helper.command, ARGS[helper.name], cwd, env);
        const finish = (forced) => {
            if (settled) {
                return;
            }
            settled = true;
            clearTimeout(timer);
            opts.signal?.removeEventListener('abort', onAbort);
            // O aviso de limite tambem pode vir como resposta comum.
            if (!error && files.size === 0 && text.length < 300 && LIMIT_RE.test(text)) {
                error = text;
            }
            const failure = forced || error || (finished ? '' : stderr.trim().slice(-600) || 'terminou sem responder');
            const needsLogin = !!failure && /not logged in|\/login|unauthorized|\b401\b|authenticat|codex login/i.test(failure);
            const limited = !!failure && !forced && !needsLogin && LIMIT_RE.test(failure);
            if (limited) {
                pausedUntil.set(helper.command, Date.now() + PAUSE_MS);
            }
            resolve({ text: text.trim(), files: [...files], ...(failure ? { error: failure } : {}), ...(needsLogin ? { needsLogin } : {}), ...(limited ? { limited } : {}) });
        };
        const stop = (why) => { (0, mcp_client_1.killTree)(child); finish(why); };
        const onAbort = () => stop('cancelado');
        const timer = setTimeout(() => stop(`passou de ${TIMEOUT_MS / 60000} minutos`), TIMEOUT_MS);
        opts.signal?.addEventListener('abort', onAbort);
        const touched = (p) => { if (typeof p === 'string' && p) {
            files.add(path.resolve(cwd, p));
        } };
        const say = (verb, p) => opts.onProgress?.(typeof p === 'string' ? `${verb} ${path.basename(p)}` : verb);
        const onEvent = (e) => {
            // Claude Code
            if (e.type === 'assistant') {
                for (const b of e.message?.content ?? []) {
                    if (b.type !== 'tool_use') {
                        continue;
                    }
                    const file = b.input?.file_path;
                    if (b.name === 'Edit' || b.name === 'Write') {
                        touched(file);
                        say('alterando', file);
                    }
                    else if (b.name === 'Read') {
                        say('lendo', file);
                    }
                    else {
                        say('pesquisando no projeto');
                    }
                }
            }
            else if (e.type === 'result') {
                finished = true;
                if (e.is_error || (e.subtype && e.subtype !== 'success')) {
                    error = String(e.result || e.errors?.join('; ') || e.subtype);
                }
                else {
                    text = String(e.result ?? '');
                }
            }
            // Codex
            else if (e.type === 'item.started' && e.item?.type === 'command_execution') {
                say('executando um comando');
            }
            else if (e.type === 'item.completed') {
                if (e.item?.type === 'agent_message' || e.item?.type === 'assistant_message') {
                    text = String(e.item.text ?? '');
                }
                if (e.item?.type === 'file_change') {
                    for (const c of e.item.changes ?? []) {
                        touched(c.path);
                        say('alterando', c.path);
                    }
                }
            }
            else if (e.type === 'turn.completed') {
                finished = true;
                error = '';
            }
            else if (e.type === 'turn.failed' || e.type === 'error') {
                error = String(e.error?.message ?? e.message ?? 'falhou');
            }
        };
        child.stdout.setEncoding('utf8');
        child.stdout.on('data', (chunk) => {
            buffer += chunk;
            const lines = buffer.split('\n');
            buffer = lines.pop();
            for (const line of lines) {
                try {
                    onEvent(JSON.parse(line));
                }
                catch { /* linha que nao e evento */ }
            }
        });
        child.stderr.on('data', (d) => { stderr = (stderr + d.toString('utf8')).slice(-4000); });
        child.on('error', err => finish(err.message));
        child.on('close', () => {
            if (buffer.trim()) {
                try {
                    onEvent(JSON.parse(buffer));
                }
                catch { /* idem */ }
            }
            finish();
        });
        // O pedido vai por stdin: nao passa pela linha de comando nem por shell.
        child.stdin.on('error', () => { });
        child.stdin.end(prompt);
    });
}
