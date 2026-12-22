import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { PathAccess } from '../../src/services/path-access';

describe('PathAccess', () => {
    let base: string, root: string, other: string, grants: Set<string>, access: PathAccess;
    beforeEach(() => {
        base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'acc-')));
        root = path.join(base, 'projeto'); other = path.join(base, 'projeto-outro');
        fs.mkdirSync(path.join(root, 'src'), { recursive: true });
        fs.mkdirSync(path.join(other, 'sub'), { recursive: true });
        fs.writeFileSync(path.join(other, 'a.txt'), 'a');
        grants = new Set();
        access = new PathAccess([root], grants, base);
    });
    afterEach(() => fs.rmSync(base, { recursive: true, force: true }));

    it('projeto e livre; fora depende de liberacao, inclusive por .. e prefixo parecido', () => {
        expect(access.isAllowed(path.join(root, 'src', 'novo.ts'))).toBe(true);
        expect(access.isAllowed(path.join(root, '..', 'projeto-outro', 'a.txt'))).toBe(false);
        expect(access.isAllowed(other)).toBe(false);
        grants.add(access.keyFor(path.join(other, 'a.txt')));
        expect(access.isAllowed(path.join(other, 'sub', 'b.txt'))).toBe(true);
        expect(access.isAllowed(base)).toBe(false);
    });

    it('atalho dentro do projeto nao da acesso ao destino', () => {
        fs.symlinkSync(other, path.join(root, 'link'), 'junction');
        expect(access.isAllowed(path.join(root, 'link', 'a.txt'))).toBe(false);
    });

    it('credenciais pedem sempre, mesmo com o computador liberado', () => {
        grants.add('path:*');
        expect(access.isAllowed(path.join(other, 'a.txt'))).toBe(true);
        for (const p of ['.ssh/config', '.aws/credentials', 'x/.env', 'chave.pem', '.gemini/oauth_creds.json']) {
            expect(access.isAllowed(path.join(base, p))).toBe(false);
        }
        expect(access.isAllowed(path.join(other, 'environment.ts'))).toBe(true);
        grants.add(access.keyFor(path.join(base, 'x', '.env')));
        expect(access.isAllowed(path.join(base, 'x', '.env'))).toBe(true);
        expect(access.isAllowed(path.join(base, 'x', '.env.local'))).toBe(false);
    });

    it('entende ~ e %USERPROFILE%', () => {
        expect(access.resolve('~/docs', root)).toBe(path.join(base, 'docs'));
        expect(access.resolve('%USERPROFILE%/docs', root)).toBe(path.join(base, 'docs'));
        expect(access.resolve('src', root)).toBe(path.join(root, 'src'));
    });

    it('comandos: pergunta ao sair do projeto, e sempre para alterar', () => {
        const file = path.join(other, 'a.txt');
        expect(access.commandNeedsApproval('npm test', root)).toBe(false);
        expect(access.commandNeedsApproval('curl http://localhost:3000/x/y', root)).toBe(false);
        expect(access.commandNeedsApproval(`type "${file}"`, root)).toBe(true);
        expect(access.commandNeedsApproval('cat ../projeto-outro/a.txt', root)).toBe(true);
        expect(access.commandNeedsApproval('npm test', other)).toBe(true);
        grants.add('path:*');
        expect(access.commandNeedsApproval(`type "${file}"`, root)).toBe(false);
        expect(access.commandNeedsApproval(`del "${file}"`, root)).toBe(true);
        expect(access.commandNeedsApproval(`echo x > "${file}"`, root)).toBe(true);
    });
});
