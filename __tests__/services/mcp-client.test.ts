import * as fs from 'fs';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';
import { McpClient, expandEnv, renderToolResult } from '../../src/services/mcp-client';

const FAKE = path.join(__dirname, '..', 'fixtures', 'fake-mcp-server.js');

const isAlive = (pid: number): boolean => { try { process.kill(pid, 0); return true; } catch { return false; } };

describe('McpClient sobre stdio', () => {
    let client: McpClient;
    afterEach(() => client.close());

    it('conecta ignorando log no stdout, pagina a lista e chama uma ferramenta', async () => {
        client = new McpClient({ command: process.execPath, args: [FAKE] });
        await client.connect();
        expect((await client.listTools()).map(t => t.name)).toEqual(['echo', 'env-args', 'fail', 'hang', 'die']);
        expect(await client.callTool('echo', { text: 'olá "mundo"' })).toEqual({ text: '{"text":"olá \\"mundo\\""}', isError: false });
        expect(await client.callTool('fail', {})).toEqual({ text: 'deu ruim', isError: true });
    });

    it('expande ${env:X} e encerra o processo ao fechar', async () => {
        process.env.EUCODE_TEST_SECRET = 's3gredo';
        client = new McpClient({ command: process.execPath, args: [FAKE], env: { FAKE_TOKEN: '${env:EUCODE_TEST_SECRET}' } });
        await client.connect();
        const info = JSON.parse((await client.callTool('env-args', {})).text);
        expect(info.token).toBe('s3gredo');
        expect(isAlive(info.pid)).toBe(true);
        client.close();
        for (let i = 0; i < 50 && isAlive(info.pid); i++) { await new Promise(r => setTimeout(r, 100)); }
        expect(isAlive(info.pid)).toBe(false);
    });

    it('cancela uma chamada pelo AbortSignal e por timeout', async () => {
        client = new McpClient({ command: process.execPath, args: [FAKE], timeoutMs: 200 });
        await client.connect();
        await expect(client.callTool('hang', {})).rejects.toThrow('sem resposta');
        const abort = new AbortController();
        const call = client.callTool('hang', {}, abort.signal);
        abort.abort();
        await expect(call).rejects.toThrow('cancelado');
        // A conexao continua util depois dos cancelamentos.
        expect((await client.callTool('echo', {})).text).toBe('{}');
    });

    it('rejeita a chamada pendente e avisa quando o processo morre', async () => {
        const onClose = jest.fn();
        client = new McpClient({ command: process.execPath, args: [FAKE] }, { onClose });
        await client.connect();
        await expect(client.callTool('die', {})).rejects.toThrow('codigo 3');
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('falha com mensagem clara para comando inexistente e protocolo desconhecido', async () => {
        client = new McpClient({ command: 'eucode-comando-que-nao-existe' });
        await expect(client.connect()).rejects.toThrow('eucode-comando-que-nao-existe');
        client = new McpClient({ command: process.execPath, args: [FAKE], env: { FAKE_VERSION: '1999-01-01' } });
        await expect(client.connect()).rejects.toThrow('versao de protocolo');
    });

    // `npx` e afins sao .cmd no Windows e exigem passar pelo cmd.exe.
    (process.platform === 'win32' ? it : it.skip)('executa um .cmd do PATH sem interpretar metacaracteres dos argumentos', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eucode mcp '));
        fs.writeFileSync(path.join(dir, 'fakemcp.cmd'), `@"${process.execPath}" "${FAKE}" %*\r\n`);
        const args = ['com espaco', 'a&echo x', '100%PATH%', 'aspas "x"', 'barra\\'];
        client = new McpClient({ command: path.join(dir, 'fakemcp'), args });
        await client.connect();
        expect(JSON.parse((await client.callTool('env-args', {})).text).argv).toEqual(args);
        client.close();
        await new Promise(r => setTimeout(r, 500));
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    });
});

describe('McpClient sobre Streamable HTTP', () => {
    let server: http.Server;
    let url: string;
    let client: McpClient;
    let session: string;
    let seen: { method: string; headers: http.IncomingHttpHeaders }[];

    beforeEach(async () => {
        session = 'sessao-1';
        seen = [];
        server = http.createServer((req, res) => {
            const chunks: Buffer[] = [];
            req.on('data', c => chunks.push(c));
            req.on('end', () => {
                if (req.url === '/antigo') { res.writeHead(307, { Location: '/mcp' }); res.end(); return; }
                const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
                seen.push({ method: body.method ?? req.method, headers: req.headers });
                if (body.method === 'initialize') {
                    res.writeHead(200, { 'Content-Type': 'application/json', 'Mcp-Session-Id': session });
                    res.end(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { protocolVersion: '2025-03-26', capabilities: {} } }));
                    return;
                }
                if (req.headers['mcp-session-id'] !== session) { res.writeHead(404); res.end(); return; }
                if (body.id === undefined) { res.writeHead(202); res.end(); return; }
                // SSE com CRLF, uma notificacao antes da resposta, caractere
                // multibyte partido entre pacotes e o stream mantido aberto.
                res.writeHead(200, { 'Content-Type': 'text/event-stream' });
                const answer = Buffer.from(
                    `event: message\r\ndata: {"jsonrpc":"2.0","method":"notifications/message","params":{}}\r\n\r\n` +
                    `data: ${JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { content: [{ type: 'text', text: 'ação' }] } })}\r\n\r\n`);
                const cut = answer.indexOf(Buffer.from('ç')) + 1;
                res.write(answer.subarray(0, cut));
                setTimeout(() => res.write(answer.subarray(cut)), 30);
            });
        });
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        url = `http://127.0.0.1:${(server.address() as any).port}/mcp`;
    });
    afterEach(async () => {
        client.close();
        server.closeAllConnections();
        await new Promise(r => server.close(r));
    });

    it('le a resposta por SSE e envia sessao, versao e cabecalhos configurados', async () => {
        client = new McpClient({ url, headers: { Authorization: 'Bearer x' } });
        await client.connect();
        expect(await client.callTool('t', {})).toEqual({ text: 'ação', isError: false });
        const call = seen.find(s => s.method === 'tools/call')!;
        expect(call.headers).toMatchObject({ authorization: 'Bearer x', 'mcp-session-id': 'sessao-1', 'mcp-protocol-version': '2025-03-26' });
    });

    it('refaz o handshake quando a sessao expira', async () => {
        client = new McpClient({ url });
        await client.connect();
        session = 'sessao-2';
        expect((await client.callTool('t', {})).text).toBe('ação');
        expect(seen.filter(s => s.method === 'initialize')).toHaveLength(2);
    });

    it('nao segue redirecionamento', async () => {
        client = new McpClient({ url: url.replace('/mcp', '/antigo'), headers: { Authorization: 'Bearer x' } });
        await expect(client.connect()).rejects.toThrow('redirecionou');
        expect(seen).toHaveLength(0);
    });

    it('explica conexao recusada', async () => {
        client = new McpClient({ url: 'http://127.0.0.1:1/mcp' });
        await expect(client.connect()).rejects.toThrow(/ECONNREFUSED|bad port/);
    });
});

describe('helpers', () => {
    it('expandEnv falha em variavel ausente', () => {
        expect(expandEnv('Bearer ${env:A}', { A: '1' })).toBe('Bearer 1');
        expect(() => expandEnv('${env:NAO_EXISTE}', {})).toThrow('NAO_EXISTE');
    });

    it('renderToolResult cobre blocos nao textuais, structuredContent e vazio', () => {
        expect(renderToolResult({ content: [{ type: 'text', text: 'a' }, { type: 'image', mimeType: 'image/png', data: 'AAAA' }] })).toBe('a\n[conteudo image image/png omitido]');
        expect(renderToolResult({ content: [], structuredContent: { n: 1 } })).toBe('{"n":1}');
        expect(renderToolResult({ content: [] })).toContain('[OK]');
    });
});
