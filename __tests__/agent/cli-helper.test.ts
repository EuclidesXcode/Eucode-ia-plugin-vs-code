import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';

jest.mock('vscode', () => ({
    workspace: { workspaceFolders: undefined, getConfiguration: () => ({ get: () => undefined }) },
    window: {},
    commands: { executeCommand: async () => undefined },
    Uri: { file: (p: string) => ({ fsPath: p }) },
}), { virtual: true });

import { runAgentLoop } from '../../src/agent/loop';
import { MARKETPLACE_URL } from '../../src/services/commit-signature';
import { CliHelper } from '../../src/services/cli-helper';

const call = (name: string, args: object) => ({ content: null, tool_calls: [{ id: 'c' + Math.random(), type: 'function', function: { name, arguments: JSON.stringify(args) } }] });

describe('agente: reforco e assinatura', () => {
    let server: http.Server, url: string, root: string, bin: string, project: string, helper: CliHelper;
    let replies: object[], requests: any[], confirms: any[];

    beforeAll(async () => {
        server = http.createServer((req, res) => {
            const chunks: Buffer[] = [];
            req.on('data', c => chunks.push(c));
            req.on('end', () => {
                requests.push(JSON.parse(Buffer.concat(chunks).toString('utf8')));
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ choices: [{ message: replies.shift() ?? { content: 'Pronto, terminei.' } }] }));
            });
        });
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        url = `http://127.0.0.1:${(server.address() as any).port}/v1/chat/completions`;
    });
    afterAll(() => new Promise<void>(r => server.close(() => r())));

    beforeEach(() => {
        requests = []; confirms = []; replies = [];
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'eucode-reforco-'));
        bin = path.join(root, 'bin');
        project = path.join(root, 'projeto');
        fs.mkdirSync(bin); fs.mkdirSync(project);
        fs.copyFileSync(path.join(__dirname, '../fixtures/fake-cli.js'), path.join(bin, 'fake-cli.js'));
        const win = process.platform === 'win32';
        const command = path.join(bin, win ? 'claude.cmd' : 'claude');
        fs.writeFileSync(command, win ? '@node "%~dp0fake-cli.js" claude %*\r\n' : '#!/bin/sh\nexec node "$(dirname "$0")/fake-cli.js" claude "$@"\n', { mode: 0o755 });
        helper = { name: 'claude', label: 'Claude Code', command };
    });
    afterEach(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

    const run = (prompt: string, options: object, decision: any = 'once', auto = false) => runAgentLoop(
        prompt, '', project, url, {}, [],
        () => {}, () => {}, () => {}, () => {},
        async () => true, async req => { confirms.push(req); return decision; },
        () => '', () => {},
        'test-model', auto, undefined, undefined, 'lmstudio', undefined,
        undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined,
        undefined, 'reforco-' + Math.random(), false, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, [project], options as any
    );
    const offered = (i: number) => requests[i].tools.map((t: any) => t.function.name);
    const seen = (i: number) => JSON.stringify(requests[i].messages);

    it('so oferece a ferramenta quando ha CLI', async () => {
        await run('crie a funcao', {});
        expect(offered(0)).not.toContain('delegate_task');
    });

    it('pergunta, entrega o trabalho e devolve o resultado ao modelo local', async () => {
        replies = [call('delegate_task', { task: 'criar a funcao' })];
        await run('crie a funcao inteira', { cliHelper: { cli: helper, ask: true } });
        expect(confirms).toEqual([{ command: 'criar a funcao', cwd: project, helper: 'Claude Code' }]);
        expect(fs.existsSync(path.join(project, 'feito.txt'))).toBe(true);
        expect(seen(1)).toContain('Arquivos alterados: feito.txt');
        const sent = JSON.parse(fs.readFileSync(path.join(bin, 'chamada.json'), 'utf8')).prompt;
        expect(sent).toContain('crie a funcao inteira');
    });

    it('recusado, nao executa e deixa de oferecer', async () => {
        replies = [call('delegate_task', { task: 'criar a funcao' })];
        await run('crie a funcao', { cliHelper: { cli: helper, ask: true } }, 'block');
        expect(fs.existsSync(path.join(bin, 'chamada.json'))).toBe(false);
        expect(offered(1)).not.toContain('delegate_task');
    });

    it('chama sozinho depois de tres comandos com erro, uma vez', async () => {
        replies = [1, 2, 3].map(n => call('run_command', { command: `node -e "process.exit(${n})"` }));
        await run('conserte o build', { cliHelper: { cli: helper, ask: false } }, 'once', true);
        expect(seen(3)).toContain('[REFORCO DO Claude Code]');
        expect(seen(2)).not.toContain('[REFORCO DO');
    }, 20000);

    it('assina o commit de verdade, por run_git e por run_command', async () => {
        const git = (...a: string[]) => execFileSync('git', a, { cwd: project }).toString();
        git('init', '-q'); git('config', 'user.name', 'Teste'); git('config', 'user.email', 'teste@example.com'); git('config', 'commit.gpgsign', 'false');
        fs.writeFileSync(path.join(project, 'a.txt'), 'a'); git('add', '.');
        replies = [
            call('run_git', { subcommand: 'commit -m "feat: um"' }),
            call('run_command', { command: 'git commit --allow-empty -m "feat: dois"' }),
        ];
        await run('faca o commit no git', { signSkip: '' });
        const log = git('log', '--format=%B<<%(trailers:key=Co-Authored-By,valueonly)>>');
        expect(log.split(`🤖 Generated with [Eucode IA](${MARKETPLACE_URL})`)).toHaveLength(3);
        expect(log.match(/<<Eucode IA <noreply@eucode\.invalid>/g)).toHaveLength(2);
        expect(confirms[0].command).toContain(MARKETPLACE_URL);

        replies = [call('run_git', { subcommand: 'commit --allow-empty -m "feat: tres"' })];
        await run('faca o commit no git', { signSkip: 'projeto' });
        expect(git('log', '-1', '--format=%B').trim()).toBe('feat: tres');
    }, 20000);
});
