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
exports.Verification = void 0;
exports.isCheckCommand = isCheckCommand;
exports.findChecks = findChecks;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
// Validacao antes de concluir: o que foi alterado precisa ter sido testado
// depois da ultima mudanca. Quem decide e o codigo, nao o modelo, que costuma
// dizer "pronto" sem rodar nada.
const CODE = /\.(?:[cm]?[jt]sx?|vue|svelte|astro|py|rs|go|java|kts?|cs|c|cc|cpp|h|hpp|php|rb|swift|dart)$/i;
const UI = /\.(?:html?|css|s[ac]ss|less|[jt]sx|vue|svelte|astro)$/i;
const TEST_FILE = /(?:^|[\\/])(?:__tests__|tests?|e2e)[\\/]|[._](?:test|spec|stories)\.[^.\\/]+$/i;
const MAX_REMINDERS = 2;
const INSTALL = /\b(?:npm|pnpm|yarn|bun|pip3?|poetry|uv|composer|gem)\s+(?:install|i|ci|add|remove|uninstall)\b/i;
const CHECK = /\b(?:build|test|tests|tsc|type-?check|compile|lint|eslint|jest|vitest|mocha|playwright|cypress|pytest|unittest|phpunit|rspec|mvnw?|gradlew?|vet)\b|\bcargo\s+check\b/i;
// So olham ou preparam: rodar um destes nao prova nada.
const LOOK = /^\s*(?:cd|ls|dir|cat|type|head|tail|echo|pwd|git|gh|mkdir|find|grep|rg|which|where|(?:node|npm|python3?)\s+(?:-v|--version))\b/i;
/** Comando que testa ou compila. Instalar um pacote chamado "...test..." nao conta. */
function isCheckCommand(cmd) {
    return cmd.split(/&&|;|\|\|/).some(part => CHECK.test(part) && !INSTALL.test(part));
}
const exists = (...p) => fs.existsSync(path.join(...p));
/** Como testar o projeto dono deste arquivo, subindo ate a raiz aberta. */
function findChecks(file, roots) {
    const root = roots.find(r => { const rel = path.relative(r, file); return !rel.startsWith('..') && !path.isAbsolute(rel); });
    if (!root) {
        return null;
    }
    for (let dir = path.dirname(file);; dir = path.dirname(dir)) {
        const found = checksIn(dir);
        if (found) {
            return { dir, ...found };
        }
        if (path.relative(root, dir) === '' || dir === path.dirname(dir)) {
            return null;
        }
    }
}
function checksIn(dir) {
    if (exists(dir, 'package.json')) {
        let scripts = {};
        try {
            scripts = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8').replace(/^\uFEFF/, '')).scripts ?? {};
        }
        catch { /* sem scripts */ }
        const pm = exists(dir, 'pnpm-lock.yaml') ? 'pnpm' : exists(dir, 'yarn.lock') ? 'yarn' : 'npm';
        const commands = [];
        if (scripts.test && !/no test specified/.test(scripts.test)) {
            commands.push(`${pm} test`);
        }
        const types = ['typecheck', 'type-check', 'build', 'compile'].find(s => scripts[s]);
        if (types) {
            commands.push(`${pm} run ${types}`);
        }
        else if (exists(dir, 'tsconfig.json')) {
            commands.push('npx tsc --noEmit');
        }
        const dev = ['dev', 'start', 'serve'].find(s => scripts[s]);
        return { commands, ...(dev ? { dev: `${pm} run ${dev}` } : {}) };
    }
    if (exists(dir, 'Cargo.toml')) {
        return { commands: ['cargo test'] };
    }
    if (exists(dir, 'go.mod')) {
        return { commands: ['go test ./...'] };
    }
    if (exists(dir, 'pom.xml')) {
        return { commands: ['mvn -q test'] };
    }
    if (exists(dir, 'build.gradle') || exists(dir, 'build.gradle.kts')) {
        return { commands: [process.platform === 'win32' ? '.\\gradlew.bat test' : './gradlew test'] };
    }
    if (exists(dir, 'pyproject.toml') || exists(dir, 'requirements.txt') || exists(dir, 'pytest.ini')) {
        return { commands: exists(dir, 'tests') || exists(dir, 'test') || exists(dir, 'pytest.ini') ? ['python -m pytest -q'] : [] };
    }
    try {
        if (fs.readdirSync(dir).some(f => /\.(sln|csproj)$/i.test(f))) {
            return { commands: ['dotnet build'] };
        }
    }
    catch { /* sem acesso */ }
    return null;
}
/** Pagina .html que carrega este .js ou .css, em projeto sem servidor nem build. */
function pageUsing(file, roots) {
    if (!/\.(js|mjs|css)$/i.test(file)) {
        return null;
    }
    const full = path.resolve(roots[0] ?? '.', file);
    const root = roots.map(r => path.resolve(r)).find(r => full.startsWith(r + path.sep));
    if (!root) {
        return null;
    }
    for (let dir = path.dirname(full);; dir = path.dirname(dir)) {
        try {
            for (const f of fs.readdirSync(dir).filter(n => /\.html?$/i.test(n)).slice(0, 20)) {
                const page = path.join(dir, f);
                if (fs.statSync(page).size < 2000000 && fs.readFileSync(page, 'utf8').includes(path.basename(full))) {
                    return page;
                }
            }
        }
        catch { /* sem acesso */ }
        if (dir === root) {
            return null;
        }
    }
}
class Verification {
    constructor(roots, canOpenPages) {
        this.roots = roots;
        this.canOpenPages = canOpenPages;
        this.code = 'none';
        this.page = 'none';
        this.projects = new Map();
        this.pageFile = '';
        this.reminders = 0;
    }
    fileChanged(file) {
        const isCode = CODE.test(file);
        const isUi = UI.test(file) && !TEST_FILE.test(file);
        if (!isCode && !isUi) {
            return;
        }
        const checks = findChecks(file, this.roots);
        // Script ou estilo de uma pagina estatica se testa abrindo a pagina.
        const host = this.canOpenPages && !checks?.dev && !checks?.commands.length ? pageUsing(file, this.roots) : null;
        if (host) {
            this.page = 'pending';
            this.pageFile = host;
            this.pageDev = undefined;
            return;
        }
        if (isCode) {
            if (checks) {
                this.projects.set(checks.dir, checks);
            }
            this.code = 'pending';
        }
        const openable = /\.html?$/i.test(file) || !!checks?.dev;
        if (isUi && openable && this.canOpenPages) {
            this.page = 'pending';
            this.pageFile = file;
            this.pageDev = checks?.dev ? checks : undefined;
        }
    }
    commandRan(cmd, ok) {
        if (this.code === 'none') {
            return;
        }
        // Sem teste nem build no projeto, vale ter executado o programa.
        const counts = isCheckCommand(cmd) || (!this.hasCommands && !LOOK.test(cmd) && !INSTALL.test(cmd));
        if (counts) {
            this.code = ok ? 'ok' : 'failed';
        }
    }
    pageChecked(ok) { this.page = ok ? 'ok' : 'failed'; }
    /** O projeto alterado tem teste, checagem de tipos ou build para rodar. */
    get hasCommands() { return [...this.projects.values()].some(p => p.commands.length > 0); }
    /** Arquivo .html a conferir, quando a tela abre sem servidor. */
    get staticPage() { return this.page !== 'none' && !this.pageDev ? this.pageFile : ''; }
    get touchedPage() { return this.page !== 'none'; }
    get codeOpen() { return this.code === 'pending' || this.code === 'failed'; }
    get pageOpen() { return this.page === 'pending' || this.page === 'failed'; }
    /** Pedido de validacao para o modelo, ou null quando nao ha o que cobrar. */
    nextReminder(shorten) {
        if ((!this.codeOpen && !this.pageOpen) || this.reminders >= MAX_REMINDERS) {
            return null;
        }
        this.reminders++;
        const steps = [];
        if (this.codeOpen) {
            const failed = this.code === 'failed' ? 'A ultima execucao falhou. ' : '';
            const list = [...this.projects.values()].filter(p => p.commands.length > 0)
                .map(p => `${p.commands.map(c => `\`${c}\``).join(' e ')} em ${shorten(p.dir) || '.'}`);
            steps.push(failed + (list.length > 0
                ? `Rode com run_command: ${list.join('; ')}.`
                : 'O projeto nao tem testes nem build: execute com run_command o que voce alterou, com um caso real, e confira a saida.'));
        }
        if (this.pageOpen) {
            const failed = this.page === 'failed' ? 'A ultima conferencia da tela apontou problema. ' : '';
            const how = this.pageDev
                ? `a url da tela alterada e start_command \`${this.pageDev.dev}\`${shorten(this.pageDev.dir) ? `, com cwd ${shorten(this.pageDev.dir)}` : ''}`
                : `url ${this.pageFile}`;
            steps.push(`${failed}Confira a tela com check_page, usando ${how}.`);
        }
        return `Antes de concluir, valide o que voce fez:\n${steps.map(s => `- ${s}`).join('\n')}\nSe algo falhar por causa da sua mudanca, corrija e valide de novo. Se nao der para validar, diga o motivo na resposta final.`;
    }
    /** Aviso para a resposta final quando ela saiu sem validacao. */
    note() {
        const parts = [];
        if (this.codeOpen) {
            parts.push(this.code === 'failed' ? 'o ultimo teste ou build falhou' : 'nenhum teste ou build passou depois da ultima alteracao');
        }
        if (this.pageOpen) {
            parts.push(this.page === 'failed' ? 'a conferencia da tela apontou problema' : 'a tela alterada nao foi conferida');
        }
        return parts.length > 0 ? `\n\n⚠ Validacao incompleta: ${parts.join('; ')}.` : '';
    }
}
exports.Verification = Verification;
