import * as fs from 'fs';
import * as net from 'net';
import * as os from 'os';
import * as path from 'path';
import { pathToFileURL } from 'url';

jest.mock('vscode', () => ({ workspace: {}, window: {} }), { virtual: true });
import { checkPage, findBrowser, resolveTarget } from '../../src/services/page-check';

describe('conferencia de tela', () => {
    it('so abre telas locais', () => {
        const r = (u: string) => resolveTarget(u, p => path.resolve('/proj', p));
        expect(r('localhost:3000/a')?.url).toBe('http://localhost:3000/a');
        expect(r('http://127.0.0.1:5173')?.url).toBe('http://127.0.0.1:5173/');
        expect(r('index.html')?.file).toBe(path.resolve('/proj/index.html'));
        for (const u of ['https://example.com', 'http://localhost.evil.com', 'http://a@localhost', 'javascript:alert(1)', 'chrome://settings', 'data:text/html,x', '']) { expect([u, r(u)]).toEqual([u, null]); }
    });

    const browser = findBrowser();
    (browser ? describe : describe.skip)('com navegador', () => {
        let dir: string;
        beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eucode-tela-')); });
        afterEach(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
        const page = (html: string) => { const f = path.join(dir, 'p.html'); fs.writeFileSync(f, html); return pathToFileURL(f).href; };

        it('tela certa: print, texto e script antes do print', async () => {
            const asked: string[] = [];
            const r = await checkPage(browser!, { url: page('<title>Loja</title><button onclick="alert(1);document.body.append(\'Menu aberto\')">Abrir</button>'), expect: 'menu', cwd: dir, script: 'document.querySelector("button").click()' },
                async (img, q) => { asked.push(q); expect(Buffer.from(img, 'base64').subarray(0, 2).toString('hex')).toBe('ffd8'); return 'OK. Aparece o menu.'; });
            expect(r.output).toContain('[TELA OK]');
            expect(r.output).toContain('Titulo: Loja');
            expect(r.output).toContain('Menu aberto');
            expect(r.output).toContain('(alert): "1"');
            expect(r.output).not.toContain('NENHUM clique');
            expect(asked[0]).toContain('menu');
        }, 30000);

        it('aponta erro, rolagem horizontal e modelo sem visao', async () => {
            const r = await checkPage(browser!, { url: page('<button>b</button><div style="width:3000px">x</div><img src="nao-existe.png"><script>throw new Error("quebrou")</script>'), expect: 'x', cwd: dir, mobile: true }, async () => null);
            expect(r.ok).toBe(false);
            for (const t of ['[TELA COM PROBLEMA]', 'quebrou', 'rolagem horizontal', 'nao-existe.png', 'nao enxerga imagens', 'NENHUM clique']) { expect(r.output).toContain(t); }
        }, 30000);

        it('sobe o servidor, usa a porta anunciada e encerra', async () => {
            fs.writeFileSync(path.join(dir, 's.js'), `const s=require('http').createServer((q,r)=>{r.setHeader('content-type','text/html');r.end('<h1>rota '+q.url+'</h1>')}).listen(0,'127.0.0.1',()=>{const p=s.address().port;require('fs').writeFileSync('porta',String(p));console.log('Local: http://127.0.0.1:'+p+'/')})`);
            const r = await checkPage(browser!, { url: 'http://localhost:9/painel', expect: 'rota', startCommand: 'node s.js', cwd: dir }, async () => 'OK');
            expect(r.output).toContain('rota /painel');
            const port = Number(fs.readFileSync(path.join(dir, 'porta'), 'utf8'));
            const open = () => new Promise<boolean>(res => { const c = net.connect(port, '127.0.0.1', () => { c.destroy(); res(true); }); c.on('error', () => res(false)); });
            for (let i = 0; i < 40 && await open(); i++) { await new Promise(x => setTimeout(x, 100)); }
            expect(await open()).toBe(false);
        }, 40000);

        it('explica servidor que nao sobe', async () => {
            await expect(checkPage(browser!, { url: 'http://localhost:9/', expect: 'x', startCommand: 'node -e "console.log(\'faltou env\');process.exit(1)"', cwd: dir }, async () => 'OK')).rejects.toThrow('faltou env');
        }, 20000);
    });
});
