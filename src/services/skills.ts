import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ToolDefinition } from './api-client';
import { words } from './mcp-manager';
import { BINARY_EXTS, CHARS_PER_TOKEN } from '../utils/constants';

// Skills no formato aberto SKILL.md (agentskills.io), o mesmo que Claude Code,
// Codex e Gemini CLI usam. O Eucode le as pastas dos outros agentes, mas so
// escreve nas proprias (.eucode/skills).

export type SkillScope = 'workspace' | 'global';

export interface Skill {
    name: string;
    description: string;
    scope: SkillScope;
    // Agentes em que a skill foi encontrada. O primeiro e o dono do arquivo usado.
    sources: string[];
    dir: string;
    file: string;
    // false: so roda quando o usuario chama com /nome.
    modelInvocable: boolean;
    // false: nao aparece no menu de /.
    userInvocable: boolean;
}

const EUCODE = 'Eucode';
const SHARED = 'Codex/Gemini'; // .agents/skills: pasta comum aos dois
const AGENT_DIRS: [string, string][] = [['.eucode', EUCODE], ['.agents', SHARED], ['.claude', 'Claude'], ['.gemini', 'Gemini'], ['.codex', 'Codex']];
const MAX_NAME = 64;
const MAX_DESCRIPTION = 1024;
const MAX_FILE_BYTES = 1024 * 1024;

// ── Leitura ────────────────────────────────────────────────────────────────

// Subconjunto de YAML que aparece em SKILL.md: escalares, aspas, blocos > e | e
// continuacao indentada. Chaves aninhadas sao ignoradas.
export function parseFrontmatter(text: string): { meta: Record<string, string>; body: string } {
    const clean = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
    const m = clean.match(/^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/);
    if (!m) { return { meta: {}, body: clean }; }
    const meta: Record<string, string> = {};
    const lines = m[1].split('\n');
    for (let i = 0; i < lines.length; i++) {
        const kv = lines[i].match(/^([A-Za-z][\w-]*):[ \t]*(.*)$/);
        if (!kv) { continue; }
        const block: string[] = [];
        while (i + 1 < lines.length && (/^[ \t]/.test(lines[i + 1]) || lines[i + 1].trim() === '')) { block.push(lines[++i].trim()); }
        let value = kv[2].trim();
        const style = value.match(/^([>|])[+-]?\d*$/);
        if (style) {
            value = block.join(style[1] === '|' ? '\n' : ' ');
        } else if (value !== '' || !block.some(l => /^(-|[\w-]+:)(\s|$)/.test(l))) {
            value = [value, ...block].join(' ');
        }
        value = value.trim();
        if (/^".*"$/s.test(value)) {
            try { value = JSON.parse(value); } catch { value = value.slice(1, -1); }
        } else if (/^'.*'$/s.test(value)) {
            value = value.slice(1, -1).replace(/''/g, "'");
        } else if (!style) {
            value = value.replace(/\s+#.*$/, '');
        }
        meta[kv[1].toLowerCase()] = value.trim();
    }
    return { meta, body: clean.slice(m[0].length) };
}

function loadSkill(dir: string, scope: SkillScope, source: string, prefix = ''): Skill | null {
    const file = path.join(dir, 'SKILL.md');
    try {
        if (fs.statSync(file).size > MAX_FILE_BYTES) { return null; }
        const { meta, body } = parseFrontmatter(fs.readFileSync(file, 'utf8'));
        const name = (prefix + (meta.name || path.basename(dir))).replace(/[^\w.:-]+/g, '-').slice(0, MAX_NAME);
        const description = meta.description || body.split('\n').map(l => l.replace(/^#+\s*/, '').trim()).find(Boolean) || '';
        // O Codex guarda a restricao em um arquivo a parte.
        let implicit = meta['disable-model-invocation'] !== 'true';
        const openai = path.join(dir, 'agents', 'openai.yaml');
        if (implicit && fs.existsSync(openai)) { implicit = !/^\s*allow_implicit_invocation:\s*false\b/m.test(fs.readFileSync(openai, 'utf8')); }
        return {
            name, description: description.replace(/\s+/g, ' ').slice(0, MAX_DESCRIPTION), scope, sources: [source], dir, file,
            modelInvocable: implicit, userInvocable: meta['user-invocable'] !== 'false',
        };
    } catch {
        return null;
    }
}

function subdirs(dir: string): string[] {
    try {
        return fs.readdirSync(dir, { withFileTypes: true })
            // Skills costumam ser links simbolicos para uma pasta unica.
            .filter(e => (e.isDirectory() || e.isSymbolicLink()) && !e.name.startsWith('.') && e.name !== 'node_modules')
            .map(e => path.join(dir, e.name)).sort();
    } catch {
        return [];
    }
}

// Agrupadores (ex: skills/synced/<conta>/<skill>) somam ate dois niveis.
function scan(root: string, scope: SkillScope, source: string, prefix = '', depth = 3): Skill[] {
    return subdirs(root).flatMap(dir => {
        const skill = fs.existsSync(path.join(dir, 'SKILL.md')) ? loadSkill(dir, scope, source, prefix) : null;
        if (skill) { return [skill]; }
        return depth > 1 ? scan(dir, scope, source, prefix, depth - 1) : [];
    });
}

function readJson(file: string): any {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

function claudePlugins(home: string): { dir: string; name: string }[] {
    const base = path.join(home, '.claude', 'plugins');
    const installed = Object.entries(readJson(path.join(base, 'installed_plugins.json'))?.plugins ?? {})
        .flatMap(([id, entries]) => (Array.isArray(entries) ? entries : [entries])
            .filter((e: any) => typeof e?.installPath === 'string')
            .map((e: any) => ({ dir: e.installPath as string, name: id.split('@')[0] })));
    const synced = subdirs(path.join(base, 'synced')).flatMap(subdirs)
        .filter(dir => fs.existsSync(path.join(dir, '.claude-plugin', 'plugin.json')))
        .map(dir => ({ dir, name: path.basename(dir) }));
    return [...installed, ...synced];
}

// Da pasta aberta ate a raiz do repositorio, como Claude Code e Codex. Fora de
// um repositorio git, so a propria pasta.
function projectDirs(cwd: string): string[] {
    const dirs: string[] = [];
    for (let dir = path.resolve(cwd); ; dir = path.dirname(dir)) {
        dirs.push(dir);
        if (fs.existsSync(path.join(dir, '.git'))) { return dirs; }
        if (path.dirname(dir) === dir) { return [dirs[0]]; }
    }
}

// Nome repetido: projeto vence global, e a skill do Eucode vence a dos outros.
export function discoverSkills(roots: string[], home: string = os.homedir()): Skill[] {
    const found: Skill[] = [];
    for (const dir of new Set(roots.flatMap(projectDirs))) {
        if (path.resolve(dir) === path.resolve(home)) { continue; } // sao as globais
        for (const [folder, source] of AGENT_DIRS) { found.push(...scan(path.join(dir, folder, 'skills'), 'workspace', source)); }
    }
    for (const [folder, source] of AGENT_DIRS) { found.push(...scan(path.join(home, folder, 'skills'), 'global', source)); }
    for (const p of claudePlugins(home)) { found.push(...scan(path.join(p.dir, 'skills'), 'global', 'Claude', `${p.name}:`)); }
    for (const ext of subdirs(path.join(home, '.gemini', 'extensions'))) { found.push(...scan(path.join(ext, 'skills'), 'global', 'Gemini')); }

    const byName = new Map<string, Skill>();
    for (const skill of found) {
        const key = skill.name.toLowerCase();
        const first = byName.get(key);
        if (!first) { byName.set(key, skill); }
        else if (!first.sources.includes(skill.sources[0])) { first.sources.push(skill.sources[0]); }
    }
    return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export const findSkill = (skills: Skill[], name: string): Skill | undefined =>
    skills.find(s => s.name.toLowerCase() === name.trim().replace(/^\//, '').toLowerCase());

// "/nome argumentos". null quando nao e uma skill (ex: um caminho "/usr/bin").
export function parseSkillCall(text: string, skills: Skill[]): { skill: Skill; args: string } | null {
    const m = text.trim().match(/^\/([\w.:-]+)(?:\s+([\s\S]*))?$/);
    const skill = m && findSkill(skills.filter(s => s.userInvocable), m[1]);
    return m && skill ? { skill, args: (m[2] ?? '').trim() } : null;
}

// ── O que vai para o modelo ────────────────────────────────────────────────

const COMMON = new Set('para com uma que use usar quando dos das nos nas por mais como the and for with when this that you your from uso faz fazer sobre esse essa isso preciso quero'.split(' '));

// Catalogo curto. Com dezenas de skills, so as mais parecidas com o pedido
// levam descricao.
export function buildCatalog(skills: Skill[], prompt: string, contextTokenBudget: number): string {
    const usable = skills.filter(s => s.modelInvocable);
    if (usable.length === 0) { return ''; }
    const tokens = (text: string) => new Set(words(text, 2).filter(w => !COMMON.has(w)));
    const wanted = [...tokens(prompt)];
    const docs = usable.map(s => ({ s, name: tokens(s.name), text: tokens(`${s.name} ${s.description}`) }));
    // Palavra que aparece em poucas skills pesa mais ("s3" diz mais que "crie").
    const weight = new Map(wanted.map(w => [w, Math.log((docs.length + 1) / (docs.filter(d => d.text.has(w)).length + 0.5))]));
    const ranked = docs
        .map(({ s, name, text }) => ({
            s,
            // As do projeto ganham vantagem: foram escolhidas para este codigo.
            score: wanted.reduce((acc, w) => acc + (text.has(w) ? weight.get(w)! * (name.has(w) ? 2 : 1) : 0), s.scope === 'workspace' ? 3 : 0),
        }))
        .sort((a, b) => b.score - a.score);
    const limit = Math.max(300, contextTokenBudget * 0.06) * CHARS_PER_TOKEN;
    const lines: string[] = [];
    let used = 0;
    for (const { s } of ranked) {
        const line = `- ${s.name}: ${s.description.length > 200 ? s.description.slice(0, 199) + '…' : s.description}`;
        if (used + line.length > limit) { break; }
        lines.push(line);
        used += line.length;
    }
    // Das demais vai so o nome: barato, e cobre o que as palavras nao casaram.
    const rest = ranked.slice(lines.length).map(r => r.s.name);
    const names: string[] = [];
    for (const name of rest) {
        used += name.length + 2;
        if (used > limit * 1.6) { break; }
        names.push(name);
    }
    const hidden = rest.length - names.length;
    return `Skills disponiveis (instrucoes prontas para tarefas especificas). Se uma delas combina com o pedido, chame use_skill com o nome ANTES de comecar:\n${lines.join('\n')}`
        + (names.length > 0 ? `\nOutras: ${names.join(', ')}` : '')
        + (hidden > 0 ? `\n(+${hidden} nao listadas; use_skill com name "*" mostra todos os nomes)` : '');
}

// Uma skill nunca ocupa mais que isto da janela; o restante vem em partes.
export const skillPartChars = (contextTokenBudget: number): number => Math.max(2000, Math.floor(contextTokenBudget * CHARS_PER_TOKEN * 0.3));

function part(text: string, offset: number, limit: number, next: (offset: number) => string): string {
    const slice = text.slice(offset, offset + limit);
    const end = offset + slice.length;
    return end < text.length ? `${slice}\n\n[Continua: ${text.length - end} caracteres restantes. Para ler: ${next(end)}]` : slice;
}

function listFiles(dir: string, base = dir, depth = 2): string[] {
    try {
        return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
            const full = path.join(dir, e.name);
            if (e.name.startsWith('.') || e.name === 'node_modules' || full === path.join(base, 'SKILL.md')) { return []; }
            if (e.isDirectory()) { return depth > 1 ? listFiles(full, base, depth - 1) : [`${path.relative(base, full).replace(/\\/g, '/')}/`]; }
            return [path.relative(base, full).replace(/\\/g, '/')];
        });
    } catch {
        return [];
    }
}

export function renderSkill(skill: Skill, args: string, limit: number, offset = 0): string {
    const { body } = parseFrontmatter(fs.readFileSync(skill.file, 'utf8'));
    const text = body.trim()
        .replace(/\$\{CLAUDE_SKILL_DIR\}/g, () => skill.dir)
        .replace(/\$ARGUMENTS\b/g, () => args);
    const content = part(text, offset, limit, end => `use_skill({"name": "${skill.name}", "offset": ${end}})`);
    if (offset > 0) { return content; }
    const files = listFiles(skill.dir);
    return [
        `### Skill: ${skill.name}`,
        `Pasta: ${skill.dir}`,
        files.length > 0 ? `Arquivos de apoio (leia com use_skill e "file"): ${files.slice(0, 30).join(', ')}${files.length > 30 ? ` (+${files.length - 30})` : ''}` : '',
        content,
    ].filter(Boolean).join('\n');
}

// Le um arquivo de apoio sem deixar sair da pasta da skill, nem por link.
export function readSkillFile(skill: Skill, file: string, limit: number, offset = 0): string {
    let full: string;
    try {
        full = fs.realpathSync(path.resolve(skill.dir, file));
    } catch {
        return `[ERROR] Arquivo "${file}" nao existe na skill ${skill.name}. Disponiveis: ${listFiles(skill.dir).slice(0, 40).join(', ') || 'nenhum'}`;
    }
    const rel = path.relative(fs.realpathSync(skill.dir), full);
    if (rel.startsWith('..') || path.isAbsolute(rel)) { return '[BLOCKED] O arquivo esta fora da pasta da skill.'; }
    const stat = fs.statSync(full);
    if (stat.isDirectory()) { return listFiles(full).join('\n') || '(pasta vazia)'; }
    if (BINARY_EXTS.has(path.extname(full).toLowerCase()) || stat.size > MAX_FILE_BYTES) { return `[ERROR] "${file}" e binario ou grande demais para ler.`; }
    return part(fs.readFileSync(full, 'utf8'), offset, limit, end => `use_skill({"name": "${skill.name}", "file": "${file}", "offset": ${end}})`);
}

// ── Criacao ────────────────────────────────────────────────────────────────

export interface SkillDraft { name: string; description: string; content: string }

export const ownSkillsDir = (base: string): string => path.join(base, '.eucode', 'skills');

export function buildSkillFile(draft: SkillDraft): { name: string; text: string } {
    const name = draft.name.trim().replace(/^\//, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, MAX_NAME).replace(/-+$/, '');
    const description = draft.description.replace(/\s+/g, ' ').trim();
    const content = parseFrontmatter(draft.content).body.trim();
    if (!name) { throw new Error('Informe um nome com letras ou numeros.'); }
    // Nomes reservados do Windows nao podem virar pasta.
    if (/^(con|prn|aux|nul|com\d|lpt\d)$/.test(name)) { throw new Error(`"${name}" e um nome reservado do Windows.`); }
    if (!description) { throw new Error('Informe a descricao: e por ela que o agente decide quando usar a skill.'); }
    if (description.length > MAX_DESCRIPTION) { throw new Error(`Descricao muito longa (maximo ${MAX_DESCRIPTION} caracteres).`); }
    if (!content) { throw new Error('Escreva as instrucoes da skill.'); }
    return { name, text: `---\nname: ${name}\ndescription: ${JSON.stringify(description)}\n---\n\n${content}\n` };
}

export function writeSkillFile(skillsDir: string, name: string, text: string): string {
    const file = path.join(skillsDir, name, 'SKILL.md');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text, 'utf8');
    return file;
}

// ── Ferramentas do agente ──────────────────────────────────────────────────

export interface SkillAccess {
    skills: Skill[];
    // Pastas em que o agente pode criar skills; workspace null = sem projeto.
    ownDirs: { global: string; workspace: string | null };
    onCreated?: () => void;
}

export const USE_SKILL: ToolDefinition = {
    name: 'use_skill',
    description: 'Carrega as instrucoes de uma skill, ou le um arquivo de apoio dela.',
    parameters: {
        type: 'object',
        properties: {
            name: { type: 'string', description: 'Nome da skill. "*" lista todas.' },
            file: { type: 'string', description: 'Opcional: arquivo de apoio, relativo a pasta da skill.' },
            offset: { type: 'number', description: 'Opcional: posicao para continuar uma leitura em partes.' },
        },
        required: ['name'],
    },
};

export const CREATE_SKILL: ToolDefinition = {
    name: 'create_skill',
    description: 'Cria ou atualiza uma skill do Eucode (instrucoes reutilizaveis). O usuario aprova antes de salvar.',
    parameters: {
        type: 'object',
        properties: {
            name: { type: 'string', description: 'Nome curto em minusculas com hifens. Ex: revisar-sql' },
            description: { type: 'string', description: 'O que a skill faz e QUANDO usar, em uma ou duas frases.' },
            content: { type: 'string', description: 'Instrucoes em Markdown: passos, regras e exemplos.' },
            scope: { type: 'string', enum: ['workspace', 'global'], description: 'workspace = so este projeto; global = todos os projetos.' },
        },
        required: ['name', 'description', 'content', 'scope'],
    },
};

export const wantsNewSkill = (prompt: string): boolean => /\b(skills?|habilidades?)\b/i.test(prompt);
