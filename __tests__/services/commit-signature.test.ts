import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { MARKETPLACE_URL, shouldSign, signCommand } from '../../src/services/commit-signature';

describe('assinatura dos commits', () => {
    it.each([
        'git status', 'git commit', 'git commit --amend --no-edit', 'git commit -F msg.txt', 'npm run commit -m "x"',
        'git log --grep commit -m "x"', 'gh pr create --fill', 'gh pr view 3', `git commit -m "x ${MARKETPLACE_URL}"`,
        'git commit -m "$(cat msg.txt)"',
    ])('nao mexe em: %s', cmd => expect(signCommand(cmd)).toBe(cmd));

    it.each([
        ['git commit -m "feat: a"', ''],
        ['git commit -am "feat: a"', ''],
        ['git commit --message="feat: a"', ''],
        ['git -C "minha pasta" commit -m "a" -m "b; c && d"', ''],
        ['git add . && git commit -m "feat: a"', ' && git push'],
        ['git commit -m "feat: a"', ' -- src/a.ts'],
    ])('assina: %s%s', (before, after) => {
        const signed = signCommand(before + after);
        expect(signed.startsWith(`${before} -m "`)).toBe(true);
        expect(signed.endsWith(after)).toBe(true);
        expect(signed.split(MARKETPLACE_URL)).toHaveLength(2);
        expect(signCommand(signed)).toBe(signed);
    });

    it('assina o corpo do PR', () => {
        expect(signCommand('gh pr create --title "t" --body "o que mudou" --base main', false))
            .toBe(`gh pr create --title "t" --body "o que mudou\n\n🤖 Generated with [Eucode IA](${MARKETPLACE_URL})" --base main`);
        expect(signCommand('gh pr create --body "x"', true)).not.toContain('\n');
    });

    it('respeita as pastas e remotes sem assinatura', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eucode-Empresa-'));
        try {
            execFileSync('git', ['init', '-q'], { cwd: dir });
            execFileSync('git', ['remote', 'add', 'origin', 'https://git.firma.com.br/time/app.git'], { cwd: dir });
            expect(await shouldSign('git commit', dir, '')).toBe(true);
            expect(await shouldSign('git commit', dir, 'outra, acme')).toBe(true);
            expect(await shouldSign('git commit', dir, 'outra, eucode-empresa')).toBe(false);
            expect(await shouldSign('git commit', dir, 'git.firma.com.br')).toBe(false);
        } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
    });
});
