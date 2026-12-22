import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

// Acesso ao computador inteiro, com permissao. As pastas do projeto sao livres;
// qualquer outra depende de uma liberacao guardada como `path:<pasta>` ou
// `path:*` (tudo). Arquivos com credenciais pedem sempre, um a um.

const SENSITIVE = /(^|[\\/])(\.ssh|\.aws|\.gnupg|\.azure|\.kube|\.docker|\.password-store)([\\/]|$)|(^|[\\/])(id_(rsa|dsa|ecdsa|ed25519)[^\\/]*|\.env(\.[^\\/]*)?|\.netrc|_netrc|\.npmrc|\.pypirc|\.git-credentials|[^\\/]*credentials?[^\\/]*|oauth_creds[^\\/]*|login data|cookies|[^\\/]*\.(pem|pfx|p12|kdbx|key|ppk))$/i;
// Comando que altera algo: fora do projeto, pergunta mesmo em pasta liberada.
const MUTATING = /(^|[\s;&|(])(del|erase|rd|rmdir|rm|mv|move|cp|copy|xcopy|robocopy|ren|rename|mkdir|md|touch|tee|chmod|chown|icacls|attrib|ln|mklink|sed\s+-i|(remove|move|copy|rename|new|set|add|clear)-(item|content|itemproperty)|out-file)(\s|$)|>/i;

export const isSensitivePath = (p: string): boolean => SENSITIVE.test(p);

// Resolve links do trecho que ja existe, para um atalho dentro do projeto nao
// servir de saida para fora dele.
function realPath(p: string): string {
    const rest: string[] = [];
    for (let dir = path.resolve(p); ; dir = path.dirname(dir)) {
        try { return path.join(fs.realpathSync.native(dir), ...rest); } catch { /* sobe */ }
        if (path.dirname(dir) === dir) { return path.resolve(p); }
        rest.unshift(path.basename(dir));
    }
}

function contains(folder: string, target: string): boolean {
    const rel = path.relative(folder, target);
    return rel === '' || (!rel.startsWith(`..${path.sep}`) && rel !== '..' && !path.isAbsolute(rel));
}

export class PathAccess {
    private readonly roots: string[];

    constructor(roots: string[], private readonly grants: Set<string>, private readonly home: string = os.homedir()) {
        this.roots = roots.map(realPath);
    }

    /** Caminho absoluto, entendendo ~, %USERPROFILE% e $HOME. */
    resolve(p: string, cwd: string): string {
        const expanded = p.trim().replace(/^["']|["']$/g, '')
            .replace(/^(~|%USERPROFILE%|\$env:USERPROFILE|\$HOME|\$\{HOME\})(?=[\\/]|$)/i, () => this.home);
        return path.resolve(cwd, expanded);
    }

    isOutside(p: string): boolean {
        const real = realPath(p);
        return !this.roots.some(r => contains(r, real));
    }

    /** Pasta que a liberacao de `p` abrange. */
    folderOf(p: string): string {
        const real = realPath(p);
        try { return fs.statSync(real).isDirectory() ? real : path.dirname(real); } catch { return path.dirname(real); }
    }

    keyFor(p: string): string {
        const real = realPath(p);
        return `path:${isSensitivePath(real) ? real : this.folderOf(real)}`;
    }

    isAllowed(p: string): boolean {
        if (!this.isOutside(p)) { return true; }
        const real = realPath(p);
        if (isSensitivePath(real)) { return this.grants.has(`path:${real}`); }
        if (this.grants.has('path:*')) { return true; }
        return [...this.grants].some(g => g.startsWith('path:') && contains(g.slice(5), real));
    }

    /**
     * O comando mexe fora do projeto sem liberacao? Le os caminhos escritos no
     * texto: cobre o uso normal, nao um comando feito para esconder o destino.
     */
    commandNeedsApproval(command: string, cwd: string): boolean {
        const found = command.match(/"[^"]+"|'[^']+'|[^\s"'=<>|;&()]+/g) ?? [];
        const paths = found.map(t => t.replace(/^["']|["']$/g, '')).filter(t =>
            /^[A-Za-z]:[\\/]/.test(t) || /^\\\\/.test(t) || /^(~|%\w+%|\$env:\w+|\$HOME|\$\{HOME\})([\\/]|$)/i.test(t)
            || /^\.\.([\\/]|$)/.test(t) || /[\\/]\.\.([\\/]|$)/.test(t)
            || (process.platform !== 'win32' && t.startsWith('/') && t !== '/dev/null'));
        const outside = [cwd, ...paths.map(t => this.resolve(t, cwd))].filter(p => this.isOutside(p));
        if (outside.length === 0) { return false; }
        return MUTATING.test(command.replace(/\d?>\s*(\/dev\/null|nul|&\d)/gi, '')) || outside.some(p => !this.isAllowed(p));
    }
}
