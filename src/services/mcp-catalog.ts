import { McpServerConfig } from './mcp-client';

// Loja de MCP: uma vitrine curada (offline) e a busca no registro oficial.

export interface CatalogInput {
    key: string;
    label: string;
    description?: string;
    required: boolean;
    secret: boolean;
    default?: string;
}

// ${input:chave} e trocado pelo valor digitado. Item que cita um campo opcional
// vazio e descartado; em `args`, o grupo inteiro (ex: ["--porta", "${input:p}"]).
export interface CatalogTemplate {
    command?: string;
    args?: (string | string[])[];
    env?: Record<string, string>;
    url?: string;
    headers?: Record<string, string>;
}

export interface CatalogEntry {
    id: string;
    name: string;
    title: string;
    description: string;
    publisher: string;
    link?: string;
    requires?: string;
    source: 'featured' | 'registry';
    template: CatalogTemplate;
    inputs: CatalogInput[];
}

const NODE = 'Node.js';
const UV = 'uv';

function npx(pkg: string, ...args: (string | string[])[]): CatalogTemplate {
    return { command: 'npx', args: ['-y', pkg, ...args] };
}
const secret = (key: string, label: string, description: string): CatalogInput => ({ key, label, description, required: true, secret: true });

type Featured = Omit<CatalogEntry, 'id' | 'source' | 'inputs'> & { inputs?: CatalogInput[] };
const FEATURED_RAW: Featured[] = [
    {
        name: 'filesystem', title: 'Filesystem', publisher: 'Model Context Protocol', requires: NODE,
        description: 'Le e escreve arquivos em uma pasta que voce escolher, fora do projeto aberto.',
        link: 'https://github.com/modelcontextprotocol/servers',
        template: npx('@modelcontextprotocol/server-filesystem', '${input:pasta}'),
        inputs: [{ key: 'pasta', label: 'Pasta permitida', description: 'Caminho completo. O servidor so acessa o que estiver dentro dela.', required: true, secret: false }],
    },
    {
        name: 'memory', title: 'Memory', publisher: 'Model Context Protocol', requires: NODE,
        description: 'Memoria persistente em grafo de conhecimento, guardada na sua maquina.',
        link: 'https://github.com/modelcontextprotocol/servers', template: npx('@modelcontextprotocol/server-memory'),
    },
    {
        name: 'sequential-thinking', title: 'Sequential Thinking', publisher: 'Model Context Protocol', requires: NODE,
        description: 'Ajuda o modelo a dividir problemas complexos em etapas.',
        link: 'https://github.com/modelcontextprotocol/servers', template: npx('@modelcontextprotocol/server-sequential-thinking'),
    },
    {
        name: 'git', title: 'Git', publisher: 'Model Context Protocol', requires: UV,
        description: 'Le, pesquisa e altera repositorios Git.',
        link: 'https://github.com/modelcontextprotocol/servers', template: { command: 'uvx', args: ['mcp-server-git'] },
    },
    {
        name: 'fetch', title: 'Fetch', publisher: 'Model Context Protocol', requires: UV,
        description: 'Baixa paginas da web e converte para texto.',
        link: 'https://github.com/modelcontextprotocol/servers', template: { command: 'uvx', args: ['mcp-server-fetch'] },
    },
    {
        name: 'playwright', title: 'Playwright', publisher: 'Microsoft', requires: NODE,
        description: 'Controla um navegador: abre paginas, clica, preenche e captura telas.',
        link: 'https://github.com/microsoft/playwright-mcp', template: npx('@playwright/mcp@latest'),
    },
    {
        name: 'chrome-devtools', title: 'Chrome DevTools', publisher: 'Google Chrome', requires: NODE,
        description: 'Inspeciona console, rede e desempenho no Chrome.',
        link: 'https://github.com/ChromeDevTools/chrome-devtools-mcp', template: npx('chrome-devtools-mcp@latest'),
    },
    {
        name: 'context7', title: 'Context7', publisher: 'Upstash',
        description: 'Documentacao atualizada de bibliotecas e frameworks.',
        link: 'https://github.com/upstash/context7', template: { url: 'https://mcp.context7.com/mcp' },
    },
    {
        name: 'microsoft-learn', title: 'Microsoft Learn', publisher: 'Microsoft',
        description: 'Pesquisa a documentacao oficial da Microsoft, .NET e Azure.',
        link: 'https://learn.microsoft.com/training/support/mcp', template: { url: 'https://learn.microsoft.com/api/mcp' },
    },
    {
        name: 'deepwiki', title: 'DeepWiki', publisher: 'Cognition',
        description: 'Perguntas sobre repositorios publicos do GitHub.',
        link: 'https://docs.devin.ai/work-with-devin/deepwiki-mcp', template: { url: 'https://mcp.deepwiki.com/mcp' },
    },
    {
        name: 'github', title: 'GitHub', publisher: 'GitHub',
        description: 'Issues, pull requests, codigo e Actions dos seus repositorios.',
        link: 'https://github.com/github/github-mcp-server',
        template: { url: 'https://api.githubcopilot.com/mcp/', headers: { Authorization: 'Bearer ${input:token}' } },
        inputs: [secret('token', 'Token de acesso pessoal', 'Crie em github.com/settings/tokens so com as permissoes que quiser liberar.')],
    },
    {
        name: 'huggingface', title: 'Hugging Face', publisher: 'Hugging Face',
        description: 'Busca modelos, datasets e artigos no Hub.',
        link: 'https://huggingface.co/mcp', template: { url: 'https://huggingface.co/mcp' },
    },
    {
        name: 'supabase', title: 'Supabase (somente leitura)', publisher: 'Supabase', requires: NODE,
        description: 'Consulta tabelas, logs e configuracao dos seus projetos.',
        link: 'https://github.com/supabase/mcp',
        template: { ...npx('@supabase/mcp-server-supabase', '--read-only'), env: { SUPABASE_ACCESS_TOKEN: '${input:token}' } },
        inputs: [secret('token', 'Access token', 'Crie em supabase.com/dashboard/account/tokens.')],
    },
    {
        name: 'mongodb', title: 'MongoDB (somente leitura)', publisher: 'MongoDB', requires: NODE,
        description: 'Explora colecoes e faz consultas no seu banco.',
        link: 'https://github.com/mongodb-js/mongodb-mcp-server',
        template: { ...npx('mongodb-mcp-server', '--readOnly'), env: { MDB_MCP_CONNECTION_STRING: '${input:conexao}' } },
        inputs: [secret('conexao', 'String de conexao', 'Ex: mongodb://localhost:27017/banco')],
    },
    {
        name: 'notion', title: 'Notion', publisher: 'Notion', requires: NODE,
        description: 'Le e edita paginas e bases do Notion.',
        link: 'https://github.com/makenotion/notion-mcp-server',
        template: { ...npx('@notionhq/notion-mcp-server'), env: { NOTION_TOKEN: '${input:token}' } },
        inputs: [secret('token', 'Token da integracao', 'Crie uma integracao em notion.so/profile/integrations.')],
    },
    {
        name: 'brave-search', title: 'Brave Search', publisher: 'Brave', requires: NODE,
        description: 'Busca na web, noticias e imagens.',
        link: 'https://github.com/brave/brave-search-mcp-server',
        template: { ...npx('@brave/brave-search-mcp-server'), env: { BRAVE_API_KEY: '${input:chave}' } },
        inputs: [secret('chave', 'API key', 'Crie em brave.com/search/api.')],
    },
    {
        name: 'firecrawl', title: 'Firecrawl', publisher: 'Firecrawl', requires: NODE,
        description: 'Extrai conteudo de sites inteiros em formato limpo.',
        link: 'https://github.com/firecrawl/firecrawl-mcp-server',
        template: { ...npx('firecrawl-mcp'), env: { FIRECRAWL_API_KEY: '${input:chave}' } },
        inputs: [secret('chave', 'API key', 'Crie em firecrawl.dev.')],
    },
];

export const FEATURED: CatalogEntry[] = FEATURED_RAW.map(e => ({ ...e, inputs: e.inputs ?? [], id: `featured:${e.name}`, source: 'featured' as const }));

// Troca os ${input:x}. null = depende de um campo opcional que ficou vazio.
function fill(template: string, values: Record<string, string>): string | null {
    let missing = false;
    const out = template.replace(/\$\{input:([^}]+)\}/g, (_m, key: string) => {
        if (!values[key]) { missing = true; }
        return values[key] ?? '';
    });
    return missing ? null : out;
}

function fillRecord(record: Record<string, string> | undefined, values: Record<string, string>): Record<string, string> | undefined {
    const entries = Object.entries(record ?? {})
        .map(([k, v]) => [k, fill(v, values)] as const)
        .filter((e): e is readonly [string, string] => e[1] !== null);
    return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

export function buildConfig(entry: CatalogEntry, typed: Record<string, string>): { config: McpServerConfig; secretKeys: string[] } {
    const values: Record<string, string> = {};
    for (const input of entry.inputs) {
        const value = (typed[input.key] ?? '').trim() || input.default || '';
        if (!value && input.required) { throw new Error(`Preencha "${input.label}".`); }
        values[input.key] = value;
    }
    const t = entry.template;
    const secretInputs = entry.inputs.filter(i => i.secret).map(i => `\${input:${i.key}}`);
    const secretKeys = [...Object.entries(t.env ?? {}), ...Object.entries(t.headers ?? {})]
        .filter(([, v]) => secretInputs.some(s => v.includes(s))).map(([k]) => k);

    if (t.url) {
        const url = fill(t.url, values);
        if (!url) { throw new Error('Preencha os campos da URL.'); }
        const headers = fillRecord(t.headers, values);
        return { config: { url, ...(headers ? { headers } : {}) }, secretKeys };
    }
    const args: string[] = [];
    for (const group of t.args ?? []) {
        const filled = (Array.isArray(group) ? group : [group]).map(a => fill(a, values));
        if (filled.every((a): a is string => a !== null)) { args.push(...filled); }
    }
    const env = fillRecord(t.env, values);
    return { config: { command: t.command, args, ...(env ? { env } : {}) }, secretKeys };
}

// ── Registro oficial (registry.modelcontextprotocol.io) ────────────────────

const REGISTRY_URL = 'https://registry.modelcontextprotocol.io/v0.1/servers';

class Inputs {
    readonly list: CatalogInput[] = [];
    add(key: string, spec: any, required: boolean): string {
        if (!this.list.some(i => i.key === key)) {
            const hint = [spec?.description, spec?.placeholder ? `Ex: ${spec.placeholder}` : ''].filter(Boolean).join(' ');
            this.list.push({
                key, label: key, required, secret: spec?.isSecret === true,
                description: hint ? hint.slice(0, 300) : undefined,
                default: typeof spec?.default === 'string' ? spec.default : undefined,
            });
        }
        return `\${input:${key}}`;
    }
    // `spec.value` pode ser fixo ou ter {variaveis}; sem value, o usuario informa.
    resolve(key: string, spec: any): string {
        if (typeof spec?.value !== 'string') { return this.add(key, spec, spec?.isRequired === true); }
        return this.expand(spec.value, spec.variables, spec.isRequired === true || spec.isRequired === undefined);
    }
    expand(value: string, variables: any, required: boolean): string {
        return value.replace(/\{([A-Za-z0-9_.-]+)\}/g, (_m, name: string) => {
            const spec = variables?.[name];
            return this.add(name, spec, spec ? spec.isRequired === true || required : required);
        });
    }
}

function convertArgs(args: any[] | undefined, inputs: Inputs): (string | string[])[] {
    return (Array.isArray(args) ? args : []).map((a, i) => {
        if (a?.type === 'named') {
            const name = String(a.name ?? '');
            if (a.value === undefined && a.default === undefined && a.format === 'boolean') { return name; }
            return [name, inputs.resolve(name.replace(/^-+/, ''), a)];
        }
        return inputs.resolve(a?.valueHint || a?.name || `arg${i + 1}`, a);
    });
}

function convertEnv(vars: any[] | undefined, inputs: Inputs): Record<string, string> {
    const env: Record<string, string> = {};
    for (const v of Array.isArray(vars) ? vars : []) {
        if (typeof v?.name === 'string') { env[v.name] = inputs.resolve(v.name, v); }
    }
    return env;
}

// O identificador vai para a linha de comando: aceitar so o formato do gerenciador
// impede que um registro malicioso injete opcoes (ex: "--call=...").
const NPM_NAME = /^(@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*$/i;
const PYPI_NAME = /^[a-z0-9][\w.-]*$/i;
const OCI_NAME = /^[a-z0-9][\w.\-/:@]*$/i;
const VERSION = /^[a-z0-9][\w.+-]*$/i;

function convertPackage(p: any): { template: CatalogTemplate; inputs: CatalogInput[]; requires: string } | null {
    if (p?.transport?.type !== 'stdio' || typeof p.identifier !== 'string') { return null; }
    const inputs = new Inputs();
    const version = typeof p.version === 'string' && VERSION.test(p.version) ? p.version : '';
    const env = convertEnv(p.environmentVariables, inputs);
    const args = () => convertArgs(p.packageArguments, inputs);
    if (p.registryType === 'npm' && NPM_NAME.test(p.identifier) && (!p.registryBaseUrl || p.registryBaseUrl === 'https://registry.npmjs.org')) {
        return { template: { command: 'npx', args: ['-y', version ? `${p.identifier}@${version}` : p.identifier, ...args()], env }, inputs: inputs.list, requires: NODE };
    }
    if (p.registryType === 'pypi' && PYPI_NAME.test(p.identifier) && (!p.registryBaseUrl || p.registryBaseUrl === 'https://pypi.org')) {
        return { template: { command: 'uvx', args: [version ? `${p.identifier}@${version}` : p.identifier, ...args()], env }, inputs: inputs.list, requires: UV };
    }
    if (p.registryType === 'oci' && OCI_NAME.test(p.identifier) && !(p.runtimeArguments?.length)) {
        const passEnv = Object.entries(env).map(([k, v]) => ['-e', v.includes('${input:') ? `${k}` : `${k}=${v}`]);
        return { template: { command: 'docker', args: ['run', '-i', '--rm', ...passEnv, p.identifier, ...args()], env }, inputs: inputs.list, requires: 'Docker' };
    }
    return null;
}

function convertRemote(r: any): { template: CatalogTemplate; inputs: CatalogInput[] } | null {
    if (r?.type !== 'streamable-http' || typeof r.url !== 'string' || !/^https:\/\//i.test(r.url)) { return null; }
    const inputs = new Inputs();
    const url = inputs.expand(r.url, r.variables, true);
    return { template: { url, headers: convertEnv(r.headers, inputs) }, inputs: inputs.list };
}

const httpsLink = (v: unknown): string | undefined => typeof v === 'string' && /^https:\/\//i.test(v) ? v : undefined;

export function convertRegistryServer(server: any): CatalogEntry | null {
    if (typeof server?.name !== 'string') { return null; }
    const converted: { template: CatalogTemplate; inputs: CatalogInput[]; requires?: string } | undefined | null =
        (Array.isArray(server.packages) ? server.packages : []).map(convertPackage).find(Boolean)
        ?? (Array.isArray(server.remotes) ? server.remotes : []).map(convertRemote).find(Boolean);
    if (!converted) { return null; }
    const [publisher, short] = [server.name.split('/')[0], server.name.split('/').pop() as string];
    return {
        id: `registry:${server.name}`,
        name: short.replace(/[^\w.-]+/g, '-').replace(/^[^A-Za-z0-9]+/, '').slice(0, 50) || 'servidor',
        title: String(server.title || short).slice(0, 80),
        description: String(server.description ?? '').slice(0, 300),
        publisher,
        link: httpsLink(server.repository?.url) ?? httpsLink(server.websiteUrl),
        requires: converted.requires,
        source: 'registry',
        template: converted.template,
        inputs: converted.inputs,
    };
}

export async function searchRegistry(query: string, cursor?: string): Promise<{ entries: CatalogEntry[]; nextCursor?: string }> {
    const params = new URLSearchParams({ version: 'latest', limit: '30', search: query });
    if (cursor) { params.set('cursor', cursor); }
    const res = await fetch(`${REGISTRY_URL}?${params}`, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) { throw new Error(`o registro respondeu HTTP ${res.status}`); }
    const body = await res.json() as any;
    const entries = (Array.isArray(body?.servers) ? body.servers : [])
        .filter((s: any) => (s?._meta?.['io.modelcontextprotocol.registry/official']?.status ?? 'active') === 'active')
        .map((s: any) => convertRegistryServer(s?.server))
        .filter((e: CatalogEntry | null): e is CatalogEntry => e !== null);
    return { entries, nextCursor: body?.metadata?.nextCursor || undefined };
}
