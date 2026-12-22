import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { findChecks, isCheckCommand, Verification } from '../../src/services/verification';

describe('validacao antes de concluir', () => {
    let root: string;
    const at = (...p: string[]) => path.join(root, ...p);
    const put = (file: string, text = '') => { fs.mkdirSync(path.dirname(at(file)), { recursive: true }); fs.writeFileSync(at(file), text); return at(file); };
    const rel = (p: string) => path.relative(root, p);
    beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'eucode-verif-')); });
    afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

    it('distingue teste de instalacao', () => {
        for (const c of ['npm test', 'npm run build', 'npx vitest run', 'cd app && npm test', 'python -m pytest', 'npx tsc --noEmit']) { expect([c, isCheckCommand(c)]).toEqual([c, true]); }
        for (const c of ['npm install -D @testing-library/react vitest', 'yarn add jest', 'npm run dev', 'ls']) { expect([c, isCheckCommand(c)]).toEqual([c, false]); }
        expect(isCheckCommand('npm install && npm test')).toBe(true);
    });

    it('acha os comandos do pacote dono do arquivo', () => {
        put('package.json', JSON.stringify({ scripts: { test: 'echo "Error: no test specified" && exit 1' } }));
        put('apps/web/package.json', JSON.stringify({ scripts: { test: 'vitest', build: 'vite build', dev: 'vite' } }));
        put('apps/web/pnpm-lock.yaml');
        expect(findChecks(put('apps/web/src/a.ts'), [root])).toEqual({ dir: at('apps/web'), commands: ['pnpm test', 'pnpm run build'], dev: 'pnpm run dev' });
        expect(findChecks(put('x.js'), [root])).toEqual({ dir: root, commands: [] });
        expect(findChecks(path.join(os.tmpdir(), 'fora.js'), [root])).toBeNull();
    });

    it('cobra o teste, aceita depois de passar e cobra de novo se mudar', () => {
        put('package.json', JSON.stringify({ scripts: { test: 'jest' } }));
        const v = new Verification([root], true);
        v.fileChanged(put('README.md'));
        expect(v.nextReminder(rel)).toBeNull();
        v.fileChanged(put('a.ts'));
        expect(v.nextReminder(rel)).toContain('`npm test`');
        v.commandRan('ls', true);
        expect(v.note()).toContain('nenhum teste');
        v.commandRan('npm test', false);
        expect(v.note()).toContain('falhou');
        v.commandRan('npm test', true);
        expect(v.nextReminder(rel)).toBeNull();
        expect(v.note()).toBe('');
        v.fileChanged(at('a.ts'));
        expect(v.nextReminder(rel)).not.toBeNull();
        expect(v.nextReminder(rel)).toBeNull();      // no maximo duas cobrancas
        expect(v.note()).toContain('Validacao incompleta');
    });

    it('script de pagina estatica se confere na pagina que o usa', () => {
        const html = put('p/index.html', '<script src="js/chat.js"></script>');
        const v = new Verification([root], true);
        v.fileChanged(put('p/js/chat.js'));
        expect(v.staticPage).toBe(html);
        expect(v.nextReminder(rel)).toContain(`check_page, usando url ${html}`);
        expect(v.nextReminder(rel)).not.toContain('run_command');
        const solto = new Verification([root], true);
        solto.fileChanged(put('p/js/outro.js'));
        expect(solto.staticPage).toBe('');
        expect(solto.nextReminder(rel)).toContain('run_command');
    });

    it('pede a tela so quando da para abrir', () => {
        const css = put('a.css'), html = put('site/index.html');
        const v = new Verification([root], true);
        v.fileChanged(css);
        expect(v.touchedPage).toBe(false);
        v.fileChanged(html);
        expect(v.nextReminder(rel)).toContain(`url ${html}`);
        v.pageChecked(true);
        expect(v.note()).toBe('');
        const none = new Verification([root], false);
        none.fileChanged(html);
        expect(none.nextReminder(rel)).toBeNull();
        put('package.json', JSON.stringify({ scripts: { dev: 'vite' } }));
        const app = new Verification([root], true);
        app.fileChanged(put('src/App.test.tsx'));
        expect(app.touchedPage).toBe(false);
        app.fileChanged(put('src/App.tsx'));
        expect(app.nextReminder(rel)).toContain('start_command `npm run dev`');
    });
});
