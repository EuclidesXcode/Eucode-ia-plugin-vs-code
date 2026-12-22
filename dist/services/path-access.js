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
exports.PathAccess = exports.isSensitivePath = void 0;
const fs = __importStar(require("fs"));
const os = __importStar(require("os"));
const path = __importStar(require("path"));
// Acesso ao computador inteiro, com permissao. As pastas do projeto sao livres;
// qualquer outra depende de uma liberacao guardada como `path:<pasta>` ou
// `path:*` (tudo). Arquivos com credenciais pedem sempre, um a um.
const SENSITIVE = /(^|[\\/])(\.ssh|\.aws|\.gnupg|\.azure|\.kube|\.docker|\.password-store)([\\/]|$)|(^|[\\/])(id_(rsa|dsa|ecdsa|ed25519)[^\\/]*|\.env(\.[^\\/]*)?|\.netrc|_netrc|\.npmrc|\.pypirc|\.git-credentials|[^\\/]*credentials?[^\\/]*|oauth_creds[^\\/]*|login data|cookies|[^\\/]*\.(pem|pfx|p12|kdbx|key|ppk))$/i;
// Comando que altera algo: fora do projeto, pergunta mesmo em pasta liberada.
const MUTATING = /(^|[\s;&|(])(del|erase|rd|rmdir|rm|mv|move|cp|copy|xcopy|robocopy|ren|rename|mkdir|md|touch|tee|chmod|chown|icacls|attrib|ln|mklink|sed\s+-i|(remove|move|copy|rename|new|set|add|clear)-(item|content|itemproperty)|out-file)(\s|$)|>/i;
const isSensitivePath = (p) => SENSITIVE.test(p);
exports.isSensitivePath = isSensitivePath;
// Resolve links do trecho que ja existe, para um atalho dentro do projeto nao
// servir de saida para fora dele.
function realPath(p) {
    const rest = [];
    for (let dir = path.resolve(p);; dir = path.dirname(dir)) {
        try {
            return path.join(fs.realpathSync.native(dir), ...rest);
        }
        catch { /* sobe */ }
        if (path.dirname(dir) === dir) {
            return path.resolve(p);
        }
        rest.unshift(path.basename(dir));
    }
}
function contains(folder, target) {
    const rel = path.relative(folder, target);
    return rel === '' || (!rel.startsWith(`..${path.sep}`) && rel !== '..' && !path.isAbsolute(rel));
}
class PathAccess {
    constructor(roots, grants, home = os.homedir()) {
        this.grants = grants;
        this.home = home;
        this.roots = roots.map(realPath);
    }
    /** Caminho absoluto, entendendo ~, %USERPROFILE% e $HOME. */
    resolve(p, cwd) {
        const expanded = p.trim().replace(/^["']|["']$/g, '')
            .replace(/^(~|%USERPROFILE%|\$env:USERPROFILE|\$HOME|\$\{HOME\})(?=[\\/]|$)/i, () => this.home);
        return path.resolve(cwd, expanded);
    }
    isOutside(p) {
        const real = realPath(p);
        return !this.roots.some(r => contains(r, real));
    }
    /** Pasta que a liberacao de `p` abrange. */
    folderOf(p) {
        const real = realPath(p);
        try {
            return fs.statSync(real).isDirectory() ? real : path.dirname(real);
        }
        catch {
            return path.dirname(real);
        }
    }
    keyFor(p) {
        const real = realPath(p);
        return `path:${(0, exports.isSensitivePath)(real) ? real : this.folderOf(real)}`;
    }
    isAllowed(p) {
        if (!this.isOutside(p)) {
            return true;
        }
        const real = realPath(p);
        if ((0, exports.isSensitivePath)(real)) {
            return this.grants.has(`path:${real}`);
        }
        if (this.grants.has('path:*')) {
            return true;
        }
        return [...this.grants].some(g => g.startsWith('path:') && contains(g.slice(5), real));
    }
    /**
     * O comando mexe fora do projeto sem liberacao? Le os caminhos escritos no
     * texto: cobre o uso normal, nao um comando feito para esconder o destino.
     */
    commandNeedsApproval(command, cwd) {
        const found = command.match(/"[^"]+"|'[^']+'|[^\s"'=<>|;&()]+/g) ?? [];
        const paths = found.map(t => t.replace(/^["']|["']$/g, '')).filter(t => /^[A-Za-z]:[\\/]/.test(t) || /^\\\\/.test(t) || /^(~|%\w+%|\$env:\w+|\$HOME|\$\{HOME\})([\\/]|$)/i.test(t)
            || /^\.\.([\\/]|$)/.test(t) || /[\\/]\.\.([\\/]|$)/.test(t)
            || (process.platform !== 'win32' && t.startsWith('/') && t !== '/dev/null'));
        const outside = [cwd, ...paths.map(t => this.resolve(t, cwd))].filter(p => this.isOutside(p));
        if (outside.length === 0) {
            return false;
        }
        return MUTATING.test(command.replace(/\d?>\s*(\/dev\/null|nul|&\d)/gi, '')) || outside.some(p => !this.isAllowed(p));
    }
}
exports.PathAccess = PathAccess;
