import { spawn } from 'child_process';
import * as path from 'path';
import * as fs from 'fs';
import { splitCommandLine } from '../services/mcp-config-store';
import { isSensitivePath } from '../services/path-access';
import { getIgnorePatterns, isIgnored } from '../utils/ignore';

const SEARCH_EXTS = new Set([
    '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.py', '.go', '.rs', '.java', '.dart',
    '.c', '.h', '.cpp', '.hpp', '.cs', '.rb', '.php', '.swift', '.kt', '.vue', '.svelte', '.lua', '.scala',
    '.html', '.css', '.scss', '.sql', '.json', '.xml', '.yml', '.yaml', '.toml', '.ini', '.properties',
    '.gradle', '.md', '.txt', '.csv', '.sh', '.ps1', '.bat',
]);
const SEARCH_IGNORED_DIRS = new Set([
    'node_modules', '.git', 'dist', 'out', 'build', 'target', 'coverage', '.next', '.cache', '__pycache__', '.venv', 'venv',
    '$recycle.bin', 'system volume information', 'appdata', 'windows', 'program files', 'program files (x86)', 'programdata',
]);
const SEARCH_MAX_RESULTS = 60;
const SEARCH_MAX_FILE = 1024 * 1024;
const SEARCH_TIMEOUT_MS = 20000;

const fold = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Busca por conteudo e por nome de arquivo, sem depender de rg/grep/sh (que nao
// existem no Windows). Ignora maiusculas e acentos. Vai em largura, para o que
// esta perto da raiz aparecer antes do limite de tempo.
export async function searchInWorkspace(query: string, dirPath: string | string[], workspaceRoot?: string): Promise<string> {
    const needle = fold(query.trim());
    if (!needle) { return '[ERROR] query nao informada.'; }
    let regex: RegExp | null = null;
    if (/[|*+?\\[\](){}^$]/.test(query)) { try { regex = new RegExp(query, 'i'); } catch { /* texto literal */ } }
    const matches = (s: string): boolean => fold(s).includes(needle) || !!regex?.test(s);

    const roots = (Array.isArray(dirPath) ? dirPath : [dirPath]).map(d => path.resolve(d || process.cwd()));
    const names: string[] = [];
    const results: string[] = [];
    const deadline = Date.now() + SEARCH_TIMEOUT_MS;
    const stop = (): boolean => results.length >= SEARCH_MAX_RESULTS || Date.now() > deadline;

    const scanFile = async (file: string): Promise<void> => {
        if (stop()) { return; }
        try {
            if ((await fs.promises.stat(file)).size > SEARCH_MAX_FILE) { return; }
            const content = await fs.promises.readFile(file, 'utf8');
            if (!regex && !fold(content).includes(needle)) { return; }
            let hits = 0;
            const lines = content.split(/\r?\n/);
            for (let i = 0; i < lines.length && hits < 3 && results.length < SEARCH_MAX_RESULTS; i++) {
                if (matches(lines[i])) { results.push(`${file}:${i + 1}:${lines[i].trim().slice(0, 200)}`); hits++; }
            }
        } catch { /* sem permissao ou removido */ }
    };

    let level = [...new Set(roots)];
    const ignoreRoot = workspaceRoot ?? roots[0];
    const hasIgnore = getIgnorePatterns(ignoreRoot).length > 0;
    while (level.length > 0 && !stop()) {
        const next: string[] = [];
        const files: string[] = [];
        for (let i = 0; i < level.length && !stop(); i += 32) {
            await Promise.all(level.slice(i, i + 32).map(async dir => {
                let entries: fs.Dirent[];
                try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return; }
                for (const e of entries) {
                    const full = path.join(dir, e.name);
                    if (isSensitivePath(full) || (hasIgnore && isIgnored(e.name, path.relative(ignoreRoot, full).replace(/\\/g, '/'), ignoreRoot))) { continue; }
                    if (e.isDirectory()) {
                        if (SEARCH_IGNORED_DIRS.has(e.name.toLowerCase())) { continue; }
                        if (names.length < 20 && matches(e.name)) { names.push(`${full}${path.sep}`); }
                        next.push(full);
                    } else if (e.isFile()) {
                        if (names.length < 20 && matches(e.name)) { names.push(full); }
                        if (SEARCH_EXTS.has(path.extname(e.name).toLowerCase())) { files.push(full); }
                    }
                }
            }));
        }
        for (let i = 0; i < files.length && !stop(); i += 32) { await Promise.all(files.slice(i, i + 32).map(scanFile)); }
        level = next;
    }

    const partial = Date.now() > deadline ? `\n[Busca parcial: passou de ${SEARCH_TIMEOUT_MS / 1000}s. Use dirPath com uma pasta mais especifica.]` : '';
    if (names.length + results.length === 0) { return `Nenhum resultado para "${query}" em ${roots.join(', ')}${partial}`; }
    return [
        names.length > 0 ? `Arquivos e pastas com esse nome:\n${names.join('\n')}` : '',
        results.length > 0 ? `${names.length > 0 ? 'No conteudo:\n' : ''}${results.join('\n')}` : '',
    ].filter(Boolean).join('\n') + partial;
}

// Blocklist de comandos destrutivos. IMPORTANTE: isto é defesa em
// profundidade, NÃO uma sandbox. Um shell é infinitamente contornável
// (aspas, variáveis, base64, encadeamento). O gate real de segurança é a
// confirmação do usuário no modo manual. Em modo AUTO não há confirmação, então
// esta lista é a única barreira automática — por isso normalizamos o comando
// antes de testar, para pegar as evasões triviais (flags separadas, espaços
// múltiplos) sem a falsa sensação de que isto bloqueia um atacante determinado.
const ALWAYS_BLOCKED = [
    // rm recursivo+forçado em qualquer ordem de flags (rm -rf, rm -fr, rm -r -f)
    /\brm\s+(-\w*\s+)*-\w*[rf]\w*\s+(-\w*\s+)*-\w*[rf]/i, // duas flags r e f separadas
    /\brm\s+-\w*r\w*f|\brm\s+-\w*f\w*r/i,                 // -rf / -fr combinadas
    /\brm\s+(-\w+\s+)*--(recursive|force)\b/i,            // formas longas
    /\bsudo\b/i, /\bdoas\b/i,
    />\s*\/dev\/(sd|hd|nvme|disk)/i,
    /\b(mkfs|fdisk|parted|dd)\b/i,
    // pipe de download direto para um shell (curl/wget ... | sh)
    /\b(curl|wget|fetch)\b[^|]*\|\s*(bash|sh|zsh|ksh)\b/i,
    /\bchmod\s+(-\w+\s+)*(777|a\+rwx)\b/i,
    /:\s*\(\)\s*\{.*\}/i,                                 // fork bomb :(){ }
    /\bgit\s+push\b[^&|;]*--force/i,
    /\bgit\s+reset\s+(-\w+\s+)*--hard/i,
    /\bgit\s+clean\s+(-\w+\s+)*-\w*f/i,
    // substituição de comando embutindo um destrutivo, ex: $(rm -rf /)
    /\$\(\s*(rm|sudo|mkfs|dd)\b/i,
    /`\s*(rm|sudo|mkfs|dd)\b/i,
];

// Normaliza o comando antes de testar contra a blocklist: colapsa espaços/tabs
// repetidos, remove quebras de linha de continuação. Reduz o espaço de evasões
// triviais (ex: "rm   -r    -f") sem tentar (impossivelmente) desfazer todo
// tipo de ofuscação de shell.
function normalizeForBlocklist(command: string): string {
    return command
        .replace(/\\\r?\n/g, ' ')   // continuação de linha
        .replace(/[\t ]+/g, ' ')    // espaços/tabs múltiplos → 1
        .trim();
}

// Subcomandos git que apenas leem — aprovados sem confirmacao do usuario
const GIT_READ_ONLY = new Set([
    'status', 'log', 'diff', 'branch', 'show', 'stash', 'remote', 'tag',
    'shortlog', 'describe', 'rev-parse', 'ls-files', 'blame',
]);

// O VS Code, quando aberto pelo Finder/Dock/Spotlight (nao por um terminal),
// roda com o PATH minimo do sistema (ex: /usr/bin:/bin:/usr/sbin:/sbin) —
// sem Homebrew, nvm, pyenv etc, porque esses so entram no PATH via
// .zshrc/.zprofile, que um app GUI nunca sourceia. O extension host herda
// esse PATH minimo, entao `spawn('sh', ...)` sem ajuste nao acha `node`,
// `npx`, `npm` etc MESMO com eles instalados e funcionando num terminal
// normal. E a mesma classe de bug do terminal integrado do proprio VS Code,
// que a Microsoft resolve rodando o shell de login do usuario uma vez para
// capturar o PATH real. Fazemos o mesmo aqui: resolvido uma vez, em cache
// pelo resto da sessao.
let shellPathPromise: Promise<string> | null = null;

function resolveShellPath(): Promise<string> {
    const fallback = process.env.PATH || '';
    if (process.platform === 'win32') { return Promise.resolve(fallback); }
    if (shellPathPromise) { return shellPathPromise; }
    shellPathPromise = new Promise((resolve) => {
        const shellBin = process.env.SHELL || '/bin/zsh';
        const marker = '__EUCODE_PATH__';
        let out = '';
        let settled = false;
        const finish = (resolvedPath: string) => {
            if (settled) { return; }
            settled = true;
            resolve(resolvedPath);
        };
        try {
            // -ilc: shell de LOGIN e INTERATIVO, para sourcear .zprofile/.zshrc/
            // .bash_profile (onde ficam os PATH de Homebrew/nvm/pyenv).
            const child = spawn(shellBin, ['-ilc', `echo "${marker}$PATH${marker}"`], { timeout: 5000 });
            child.stdout.on('data', (d: Buffer) => { out += d.toString(); });
            child.on('close', () => {
                const match = out.match(new RegExp(`${marker}(.*)${marker}`, 's'));
                finish(match?.[1]?.trim() || fallback);
            });
            child.on('error', () => finish(fallback));
        } catch {
            finish(fallback);
        }
    });
    return shellPathPromise;
}

// Diretorios comuns de runtimes/gerenciadores de pacote no macOS/Linux —
// somados por seguranca ao final do PATH resolvido, para o caso da resolucao
// via shell nao capturar algo (ex: .zshrc customizado que nao roda em -ilc).
const COMMON_BIN_DIRS = ['/opt/homebrew/bin', '/opt/homebrew/sbin', '/usr/local/bin', '/usr/local/sbin'];

export async function buildCommandEnv(): Promise<NodeJS.ProcessEnv> {
    if (process.platform === 'win32') { return process.env; }
    const shellPath = await resolveShellPath();
    const dirs = shellPath ? shellPath.split(path.delimiter) : [];
    for (const dir of COMMON_BIN_DIRS) { if (!dirs.includes(dir)) { dirs.push(dir); } }
    return { ...process.env, PATH: dirs.join(path.delimiter) };
}

function runAsync(command: string | string[], cwd: string, timeoutMs: number): Promise<string> {
    return new Promise(async resolve => {
        const env = await buildCommandEnv();
        // Lista = programa e argumentos, sem shell. Texto = shell do sistema (o
        // Windows nao tem `sh`).
        const child = Array.isArray(command)
            ? spawn(command[0], command.slice(1), { cwd, timeout: timeoutMs, env, windowsHide: true })
            : spawn(command, [], { cwd, timeout: timeoutMs, env, shell: true, windowsHide: true });
        const stdout: string[] = [];
        const stderr: string[] = [];
        child.stdout.on('data', (d: Buffer) => stdout.push(d.toString()));
        child.stderr.on('data', (d: Buffer) => stderr.push(d.toString()));
        child.on('close', (code) => {
            const out = stdout.join('').trim();
            const err = stderr.join('').trim();
            if (out) { resolve(out); return; }
            if (code !== 0 && err) { resolve(`[ERRO] ${err}`); return; }
            resolve('[OK] Command executed without output.');
        });
        child.on('error', (e) => resolve(`[ERRO] ${e.message}`));
    });
}

export function isCommandBlocked(command: string): boolean {
    const normalized = normalizeForBlocklist(command);
    return ALWAYS_BLOCKED.some(p => p.test(normalized));
}

export async function runCommand(command: string, cwd?: string): Promise<string> {
    const trimmed = command.trim();
    if (isCommandBlocked(trimmed)) {
        return `[BLOCKED] Command refused by security policy: "${trimmed}"`;
    }
    const workDir = cwd ? path.resolve(cwd) : process.cwd();
    return runAsync(trimmed, workDir, 30000);
}

export function isGitReadOnly(subcommand: string): boolean {
    const first = subcommand.trim().split(/\s+/)[0];
    return GIT_READ_ONLY.has(first);
}

export async function runGit(subcommand: string, cwd: string): Promise<string> {
    const trimmed = subcommand.trim();
    if (!trimmed) { return '[ERRO] Subcomando git vazio.'; }

    // Bloqueados absolutamente (mesmo com confirmacao)
    if (/push\s+.*--force/i.test(trimmed) || /reset\s+--hard/i.test(trimmed) || /clean\s+-f/i.test(trimmed)) {
        return `[BLOCKED] Destructive git operation not allowed: "git ${trimmed}". If necessary, instruct the user to run it manually.`;
    }

    // Sem shell: `status; outra-coisa` nao vira um segundo comando.
    let args: string[];
    try { args = splitCommandLine(trimmed); } catch (e) { return `[ERRO] ${e instanceof Error ? e.message : String(e)}`; }
    return runAsync(['git', ...args], cwd, 30000);
}
