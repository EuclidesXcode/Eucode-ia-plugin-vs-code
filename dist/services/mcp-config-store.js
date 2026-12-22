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
exports.addServers = addServers;
exports.removeServer = removeServer;
exports.setServerDisabled = setServerDisabled;
exports.splitCommandLine = splitCommandLine;
exports.parsePairs = parsePairs;
exports.parseSnippet = parseSnippet;
exports.extractSecrets = extractSecrets;
exports.secretIds = secretIds;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const mcp_manager_1 = require("./mcp-manager");
function readRaw(file) {
    if (!fs.existsSync(file)) {
        return { mcpServers: {} };
    }
    let parsed;
    try {
        parsed = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    }
    catch (e) {
        throw new Error(`${path.basename(file)} tem JSON invalido. Corrija o arquivo antes de continuar: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error(`${path.basename(file)} deve conter um objeto JSON.`);
    }
    const servers = parsed.mcpServers ?? {};
    if (typeof servers !== 'object' || Array.isArray(servers)) {
        throw new Error('"mcpServers" deve ser um objeto.');
    }
    return { ...parsed, mcpServers: servers };
}
function writeRaw(file, raw) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(raw, null, 2) + '\n', 'utf8');
}
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
function addServers(file, servers) {
    const raw = readRaw(file);
    for (const [name, config] of Object.entries(servers)) {
        if (!/^[A-Za-z0-9][\w .-]{0,49}$/.test(name)) {
            throw new Error(`Nome invalido: "${name}". Use letras, numeros, ponto, hifen, espaco ou _ (ate 50).`);
        }
        if (hasOwn(raw.mcpServers, name)) {
            throw new Error(`Ja existe um servidor chamado "${name}".`);
        }
        const problem = (0, mcp_manager_1.validateServer)(config);
        if (problem) {
            throw new Error(`"${name}": ${problem}.`);
        }
        raw.mcpServers[name] = config;
    }
    writeRaw(file, raw);
}
function removeServer(file, name) {
    const raw = readRaw(file);
    if (!hasOwn(raw.mcpServers, name)) {
        return null;
    }
    const removed = raw.mcpServers[name];
    delete raw.mcpServers[name];
    writeRaw(file, raw);
    return removed;
}
function setServerDisabled(file, name, disabled) {
    const raw = readRaw(file);
    if (!hasOwn(raw.mcpServers, name)) {
        throw new Error(`Servidor "${name}" nao encontrado.`);
    }
    // Remover a chave (em vez de gravar false) devolve a definicao original, e
    // com ela a aprovacao ja dada a um servidor do workspace.
    if (disabled) {
        raw.mcpServers[name].disabled = true;
    }
    else {
        delete raw.mcpServers[name].disabled;
    }
    writeRaw(file, raw);
}
// Separa uma linha de comando em programa + argumentos, respeitando aspas. A
// barra invertida e literal: "C:\projetos" e o caso comum no Windows.
function splitCommandLine(line) {
    const out = [];
    let current = '';
    let quote = '';
    let started = false;
    for (const ch of line.trim()) {
        if (quote) {
            if (ch === quote) {
                quote = '';
            }
            else {
                current += ch;
            }
        }
        else if (ch === '"' || ch === "'") {
            quote = ch;
            started = true;
        }
        else if (/\s/.test(ch)) {
            if (started) {
                out.push(current);
            }
            current = '';
            started = false;
        }
        else {
            current += ch;
            started = true;
        }
    }
    if (quote) {
        throw new Error('Aspas abertas no comando.');
    }
    if (started) {
        out.push(current);
    }
    return out;
}
// Linhas "CHAVE=valor" (ambiente) ou "Nome: valor" (cabecalhos).
function parsePairs(text, separator) {
    const out = {};
    for (const line of text.split(/\r?\n/).map(l => l.trim()).filter(Boolean)) {
        const at = line.indexOf(separator);
        if (at < 1) {
            throw new Error(`Linha invalida: use ${separator === '=' ? 'CHAVE=valor' : 'Nome: valor'}.`);
        }
        out[line.slice(0, at).trim()] = line.slice(at + 1).trim();
    }
    return out;
}
// Aceita o trecho que os READMEs trazem: com "mcpServers" (Claude, Cursor),
// "servers" (VS Code), so o mapa, ou ate sem as chaves externas.
function parseSnippet(text) {
    const trimmed = text.trim().replace(/,$/, '');
    let parsed;
    try {
        parsed = JSON.parse(trimmed.startsWith('{') ? trimmed : `{${trimmed}}`);
    }
    catch (e) {
        throw new Error(`JSON invalido: ${e instanceof Error ? e.message : String(e)}`);
    }
    const map = parsed.mcpServers ?? parsed.servers ?? parsed;
    if (!map || typeof map !== 'object' || Array.isArray(map) || Object.keys(map).length === 0) {
        throw new Error('Nenhum servidor encontrado no JSON.');
    }
    if (typeof map.command === 'string' || typeof map.url === 'string') {
        throw new Error('Falta o nome do servidor: use {"nome": { ... }}.');
    }
    if (JSON.stringify(map).includes('${input:')) {
        throw new Error('Troque os campos ${input:...} pelos valores reais.');
    }
    return map;
}
const SECRET_KEY = /key|token|secret|passw|pwd|auth|credential|connection|dsn|cookie/i;
// Tira valores sensiveis de env/headers e deixa no lugar ${secret:servidor/CHAVE}.
// `known` marca chaves que o catalogo declarou como segredo.
function extractSecrets(name, config, known = []) {
    const secrets = {};
    const out = { ...config };
    for (const field of ['env', 'headers']) {
        const record = config[field];
        if (!record || typeof record !== 'object') {
            continue;
        }
        const next = {};
        for (const [key, value] of Object.entries(record)) {
            const sensitive = known.includes(key) || SECRET_KEY.test(key);
            if (sensitive && typeof value === 'string' && value !== '' && !value.includes('${')) {
                const id = `${name}/${key}`;
                secrets[id] = value;
                next[key] = `\${secret:${id}}`;
            }
            else {
                next[key] = value;
            }
        }
        out[field] = next;
    }
    return { config: out, secrets };
}
function secretIds(config) {
    return [...JSON.stringify(config ?? {}).matchAll(/\$\{secret:([^}]+)\}/g)].map(m => m[1]);
}
