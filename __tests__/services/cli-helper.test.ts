import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

jest.mock('vscode', () => ({ workspace: {}, window: {} }), { virtual: true });

import { CliName, detectCliHelpers, runCliHelper } from '../../src/services/cli-helper';

const win = process.platform === 'win32';

describe('reforco por CLI', () => {
    let root: string, bin: string, project: string;

    function install(name: CliName, dir = bin) {
        fs.mkdirSync(dir, { recursive: true });
        fs.copyFileSync(path.join(__dirname, '../fixtures/fake-cli.js'), path.join(dir, 'fake-cli.js'));
        fs.writeFileSync(path.join(dir, win ? `${name}.cmd` : name), win
            ? `@node "%~dp0fake-cli.js" ${name} %*\r\n`
            : `#!/bin/sh\nexec node "$(dirname "$0")/fake-cli.js" ${name} "$@"\n`, { mode: 0o755 });
    }
    const call = () => JSON.parse(fs.readFileSync(path.join(bin, 'chamada.json'), 'utf8'));

    beforeEach(() => {
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'eucode cli-'));
        bin = path.join(root, 'bin');
        project = path.join(root, 'projeto');
        fs.mkdirSync(project);
    });
    afterEach(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

    it('nao encontra nada quando nao ha CLI', async () => {
        expect(await detectCliHelpers({ PATH: bin }, root)).toEqual([]);
    });

    it('encontra no PATH e na pasta de instalacao do usuario', async () => {
        install('codex');
        install('claude', path.join(root, '.local', 'bin'));
        expect((await detectCliHelpers({ PATH: bin }, root)).map(h => h.name)).toEqual(['claude', 'codex']);
    });

    it.each(['claude', 'codex'] as const)('%s: manda o pedido por stdin e devolve resposta e arquivos', async name => {
        install(name);
        const [helper] = await detectCliHelpers({ PATH: bin }, root);
        const progress: string[] = [];
        const r = await runCliHelper(helper, 'faça "isto" & aquilo', project, {
            env: { ...process.env, CLAUDECODE: '1' }, onProgress: s => progress.push(s),
        });
        expect(r).toEqual({ text: 'Criei a função.', files: [path.join(project, 'feito.txt')] });
        expect(progress).toEqual(['alterando feito.txt']);
        const c = call();
        expect(c.prompt).toBe('faça "isto" & aquilo');
        expect(c.args.join(' ')).not.toContain('isto');
        expect(c.nested).toBeUndefined();
        expect(fs.realpathSync(c.cwd)).toBe(fs.realpathSync(project));
        if (name === 'claude') {
            expect(c.args[c.args.indexOf('--tools') + 1]).toBe('Read,Glob,Grep,Edit,Write');
            expect(c.args).toContain('--restricted');
            expect(c.args).toContain('Read(**/.env)');
        } else {
            expect(c.args[c.args.indexOf('--sandbox') + 1]).toBe('workspace-write');
        }
    });

    it('avisa falta de login, falha e cancelamento', async () => {
        install('claude');
        const [helper] = await detectCliHelpers({ PATH: bin }, root);
        expect((await runCliHelper(helper, 'SEM_LOGIN', project)).needsLogin).toBe(true);
        expect(await runCliHelper(helper, 'QUEBRA', project)).toMatchObject({ error: 'falha interna', files: [] });
        const ac = new AbortController();
        setTimeout(() => ac.abort(), 700);
        expect((await runCliHelper(helper, 'DEMORA', project, { signal: ac.signal })).error).toBe('cancelado');
        // O processo real (neto, no Windows) tambem precisa morrer.
        const { pid } = call();
        const alive = () => { try { process.kill(pid, 0); return true; } catch { return false; } };
        for (let i = 0; i < 50 && alive(); i++) { await new Promise(r => setTimeout(r, 100)); }
        expect(alive()).toBe(false);
    });
});
