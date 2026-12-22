import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { buildCatalog, buildSkillFile, discoverSkills, findSkill, parseFrontmatter, parseSkillCall, readSkillFile, renderSkill, writeSkillFile } from '../../src/services/skills';

describe('skills', () => {
    let base: string, home: string, repo: string;
    const put = (root: string, rel: string, text: string) => {
        const f = path.join(root, rel);
        fs.mkdirSync(path.dirname(f), { recursive: true });
        fs.writeFileSync(f, text);
    };
    const md = (name: string, description = `faz ${name}`, extra = '', body = 'corpo') => `---\nname: ${name}\ndescription: ${description}\n${extra}---\n${body}\n`;

    beforeEach(() => {
        base = fs.mkdtempSync(path.join(os.tmpdir(), 'skills-'));
        home = path.join(base, 'home');
        repo = path.join(home, 'docs', 'repo');
        fs.mkdirSync(path.join(repo, '.git'), { recursive: true });
    });
    afterEach(() => fs.rmSync(base, { recursive: true, force: true }));

    it('le frontmatter com blocos, aspas, BOM e CRLF', () => {
        const { meta, body } = parseFrontmatter('\uFEFF---\r\nname: a # nota\r\ndescription: >-\r\n  linha um\r\n  linha dois\r\nq: "x: \\"y\\""\r\ns: \'d\'\'agua\'\r\nlista:\r\n  - 1\r\nlit: |\r\n  a\r\n  b\r\nlonga: um\r\n  dois\r\n---\r\noi');
        expect(meta).toEqual({ name: 'a', description: 'linha um linha dois', q: 'x: "y"', s: "d'agua", lista: '', lit: 'a\nb', longa: 'um dois' });
        expect(body).toBe('oi');
        expect(parseFrontmatter('# Sem cabecalho').body).toBe('# Sem cabecalho');
    });

    it('acha skills globais e do projeto de todos os agentes', () => {
        put(home, '.claude/skills/c1/SKILL.md', md('c1'));
        put(home, '.claude/skills/synced/conta/c2/SKILL.md', md('c2'));
        put(home, '.claude/skills/.trash/lixo/SKILL.md', md('lixo'));
        put(home, '.claude/plugins/marketplaces/m/skills/nao/SKILL.md', md('nao'));
        put(home, '.claude/plugins/synced/conta/pdf/.claude-plugin/plugin.json', '{}');
        put(home, '.claude/plugins/synced/conta/pdf/skills/ver/SKILL.md', md('ver'));
        put(base, 'inst/skills/p/SKILL.md', md('p'));
        put(home, '.claude/plugins/installed_plugins.json', JSON.stringify({ version: 2, plugins: { 'kit@loja': [{ installPath: path.join(base, 'inst') }] } }));
        put(home, '.agents/skills/a1/SKILL.md', md('a1'));
        put(home, '.gemini/skills/g1/SKILL.md', md('g1'));
        put(home, '.gemini/extensions/ext/skills/g2/SKILL.md', md('g2'));
        put(repo, '.claude/skills/local/SKILL.md', md('local'));
        put(repo, 'pacote/.agents/skills/sub/SKILL.md', md('sub'));
        put(home, 'docs/.claude/skills/fora/SKILL.md', md('fora')); // acima da raiz do repo
        const skills = discoverSkills([path.join(repo, 'pacote')], home);
        expect(skills.map(s => s.name)).toEqual(['a1', 'c1', 'c2', 'g1', 'g2', 'kit:p', 'local', 'pdf:ver', 'sub']);
        expect(findSkill(skills, 'local')).toMatchObject({ scope: 'workspace', sources: ['Claude'] });
        expect(findSkill(skills, '/A1')).toMatchObject({ scope: 'global', sources: ['Codex/Gemini'] });
    });

    it('junta repetidas: projeto vence global, e Eucode vence os outros', () => {
        put(home, '.claude/skills/x/SKILL.md', md('x', 'global claude'));
        put(home, '.agents/skills/x/SKILL.md', md('x', 'global agents'));
        put(home, '.eucode/skills/y/SKILL.md', md('y', 'eucode'));
        put(home, '.claude/skills/y/SKILL.md', md('y', 'claude'));
        put(repo, '.gemini/skills/x/SKILL.md', md('x', 'projeto'));
        const skills = discoverSkills([repo], home);
        expect(skills).toHaveLength(2);
        expect(findSkill(skills, 'x')).toMatchObject({ description: 'projeto', sources: ['Gemini', 'Codex/Gemini', 'Claude'] });
        expect(findSkill(skills, 'y')).toMatchObject({ description: 'eucode' });
    });

    it('respeita as restricoes de invocacao', () => {
        put(home, '.claude/skills/manual/SKILL.md', md('manual', 'd', 'disable-model-invocation: true\n'));
        put(home, '.claude/skills/oculta/SKILL.md', md('oculta', 'd', 'user-invocable: false\n'));
        put(home, '.agents/skills/codex/SKILL.md', md('codex'));
        put(home, '.agents/skills/codex/agents/openai.yaml', 'policy:\n  allow_implicit_invocation: false\n');
        const skills = discoverSkills([], home);
        const catalog = buildCatalog(skills, '', 8192);
        expect(catalog).toContain('oculta');
        expect(catalog).not.toMatch(/manual|codex/);
        expect(parseSkillCall('/manual a b', skills)).toMatchObject({ args: 'a b' });
        expect(parseSkillCall('/oculta', skills)).toBeNull();
        expect(parseSkillCall('/usr/bin', skills)).toBeNull();
    });

    it('com muitas skills, o catalogo cabe no limite e prioriza o pedido', () => {
        for (let i = 0; i < 400; i++) { put(home, `.claude/skills/s${i}/SKILL.md`, md(`s${i}`, 'texto generico '.repeat(30))); }
        put(home, '.claude/skills/zz-sql/SKILL.md', md('zz-sql', 'Revisa consultas SQL'));
        const catalog = buildCatalog(discoverSkills([], home), 'revise esta consulta sql', 8192);
        expect(catalog.length).toBeLessThan(3600);
        expect(catalog.split('\n')[1]).toContain('zz-sql');
        expect(catalog).toMatch(/\nOutras: s\d+, /);
        expect(catalog).toMatch(/\+\d+ nao listadas/);
    });

    it('le em partes sem perder texto e nao sai da pasta', () => {
        const body = Array.from({ length: 900 }, (_, i) => `linha ${i}`).join('\n');
        put(home, '.claude/skills/g/SKILL.md', md('g', 'd', '', `${body}\n$ARGUMENTS`));
        put(home, '.claude/skills/g/references/a.md', 'apoio');
        put(home, '.claude/skills/segredo.txt', 'x');
        const skill = discoverSkills([], home)[0];
        const first = renderSkill(skill, '$& arg', 3000);
        expect(first).toContain('references/a.md');
        let all = '', offset = 0;
        for (;;) {
            const p = renderSkill(skill, '$& arg', 3000, offset);
            const next = p.match(/"offset": (\d+)/);
            const text = p.replace(/\n\n\[Continua[\s\S]*$/, '');
            all += offset === 0 ? text.slice(text.indexOf('linha 0')) : text;
            if (!next) { break; }
            offset = Number(next[1]);
        }
        expect(all).toBe(`${body}\n$& arg`);
        expect(readSkillFile(skill, 'references/a.md', 3000)).toBe('apoio');
        expect(readSkillFile(skill, '../segredo.txt', 3000)).toContain('[BLOCKED]');
        expect(readSkillFile(skill, 'nada.md', 3000)).toContain('references/a.md');
    });

    it('cria uma skill valida que a propria descoberta le de volta', () => {
        const { name, text } = buildSkillFile({ name: '/Revisão de SQL!', description: 'Usa: "aspas"\ne #hash', content: '---\nname: outro\n---\n# Passos' });
        expect(name).toBe('revisao-de-sql');
        writeSkillFile(path.join(home, '.eucode', 'skills'), name, text);
        const [skill] = discoverSkills([], home);
        expect(skill).toMatchObject({ name, description: 'Usa: "aspas" e #hash', sources: ['Eucode'] });
        expect(renderSkill(skill, '', 3000)).toContain('# Passos');
        const ok = { name: 'a', description: 'b', content: 'c' };
        for (const bad of [{ ...ok, name: '../' }, { ...ok, name: 'CON' }, { ...ok, description: ' ' }, { ...ok, content: '' }]) {
            expect(() => buildSkillFile(bad)).toThrow();
        }
    });
});
