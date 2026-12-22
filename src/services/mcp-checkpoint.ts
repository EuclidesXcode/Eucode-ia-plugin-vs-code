import * as crypto from 'crypto';
import * as path from 'path';
import { McpAgentTool, McpToolProvider } from './mcp-manager';

// Guarda o contexto base da tarefa no servidor MCP de memoria
// (@modelcontextprotocol/server-memory ou compativel), para retomar o trabalho
// depois de reiniciar o contexto ou em outra conversa. Mexe so no proprio
// registro, um por projeto. Qualquer falha e ignorada: a memoria local da sessao
// continua valendo.

const TIMEOUT_MS = 5000;
type MemoryTools = Record<'create_entities' | 'delete_entities' | 'open_nodes', McpAgentTool>;

function findMemory(mcp: McpToolProvider | undefined): MemoryTools | null {
    const tools = mcp?.getTools() ?? [];
    for (const server of new Set(tools.map(t => t.server))) {
        const get = (name: string) => tools.find(t => t.server === server && t.tool === name);
        const create_entities = get('create_entities'), delete_entities = get('delete_entities'), open_nodes = get('open_nodes');
        if (create_entities && delete_entities && open_nodes) { return { create_entities, delete_entities, open_nodes }; }
    }
    return null;
}

/** Um registro por pasta de projeto; o hash separa pastas de mesmo nome. */
export const checkpointName = (root: string): string =>
    `eucode:${path.basename(root)}:${crypto.createHash('sha256').update(path.resolve(root).toLowerCase()).digest('hex').slice(0, 8)}`;

async function call(mcp: McpToolProvider, tool: McpAgentTool, args: Record<string, unknown>, signal?: AbortSignal): Promise<string> {
    const ctl = new AbortController();
    const abort = () => ctl.abort();
    const timer = setTimeout(abort, TIMEOUT_MS);
    signal?.addEventListener('abort', abort);
    try { return await mcp.callTool(tool, args, ctl.signal); }
    catch { return ''; }
    finally { clearTimeout(timer); signal?.removeEventListener('abort', abort); }
}

export async function saveCheckpoint(mcp: McpToolProvider | undefined, root: string, text: string, signal?: AbortSignal): Promise<boolean> {
    const memory = findMemory(mcp);
    if (!memory || !text) { return false; }
    const name = checkpointName(root);
    // create_entities ignora nome repetido: o registro anterior sai antes.
    await call(mcp!, memory.delete_entities, { entityNames: [name] }, signal);
    const out = await call(mcp!, memory.create_entities, { entities: [{ name, entityType: 'tarefa-eucode', observations: [text] }] }, signal);
    return out.includes(name);
}

export async function loadCheckpoint(mcp: McpToolProvider | undefined, root: string, signal?: AbortSignal): Promise<string> {
    const memory = findMemory(mcp);
    if (!memory) { return ''; }
    const name = checkpointName(root);
    const out = await call(mcp!, memory.open_nodes, { names: [name] }, signal);
    try {
        const start = out.indexOf('{');
        const found = JSON.parse(out.slice(start, out.lastIndexOf('}') + 1)).entities?.find((e: any) => e?.name === name);
        return Array.isArray(found?.observations) ? found.observations.map(String).join('\n') : '';
    } catch { return ''; }
}
