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
exports.checkpointName = void 0;
exports.saveCheckpoint = saveCheckpoint;
exports.loadCheckpoint = loadCheckpoint;
const crypto = __importStar(require("crypto"));
const path = __importStar(require("path"));
// Guarda o contexto base da tarefa no servidor MCP de memoria
// (@modelcontextprotocol/server-memory ou compativel), para retomar o trabalho
// depois de reiniciar o contexto ou em outra conversa. Mexe so no proprio
// registro, um por projeto. Qualquer falha e ignorada: a memoria local da sessao
// continua valendo.
const TIMEOUT_MS = 5000;
function findMemory(mcp) {
    const tools = mcp?.getTools() ?? [];
    for (const server of new Set(tools.map(t => t.server))) {
        const get = (name) => tools.find(t => t.server === server && t.tool === name);
        const create_entities = get('create_entities'), delete_entities = get('delete_entities'), open_nodes = get('open_nodes');
        if (create_entities && delete_entities && open_nodes) {
            return { create_entities, delete_entities, open_nodes };
        }
    }
    return null;
}
/** Um registro por pasta de projeto; o hash separa pastas de mesmo nome. */
const checkpointName = (root) => `eucode:${path.basename(root)}:${crypto.createHash('sha256').update(path.resolve(root).toLowerCase()).digest('hex').slice(0, 8)}`;
exports.checkpointName = checkpointName;
async function call(mcp, tool, args, signal) {
    const ctl = new AbortController();
    const abort = () => ctl.abort();
    const timer = setTimeout(abort, TIMEOUT_MS);
    signal?.addEventListener('abort', abort);
    try {
        return await mcp.callTool(tool, args, ctl.signal);
    }
    catch {
        return '';
    }
    finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
    }
}
async function saveCheckpoint(mcp, root, text, signal) {
    const memory = findMemory(mcp);
    if (!memory || !text) {
        return false;
    }
    const name = (0, exports.checkpointName)(root);
    // create_entities ignora nome repetido: o registro anterior sai antes.
    await call(mcp, memory.delete_entities, { entityNames: [name] }, signal);
    const out = await call(mcp, memory.create_entities, { entities: [{ name, entityType: 'tarefa-eucode', observations: [text] }] }, signal);
    return out.includes(name);
}
async function loadCheckpoint(mcp, root, signal) {
    const memory = findMemory(mcp);
    if (!memory) {
        return '';
    }
    const name = (0, exports.checkpointName)(root);
    const out = await call(mcp, memory.open_nodes, { names: [name] }, signal);
    try {
        const start = out.indexOf('{');
        const found = JSON.parse(out.slice(start, out.lastIndexOf('}') + 1)).entities?.find((e) => e?.name === name);
        return Array.isArray(found?.observations) ? found.observations.map(String).join('\n') : '';
    }
    catch {
        return '';
    }
}
