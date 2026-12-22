import * as http from 'http';
import { callAI, classifyApiError, describeError, resolveModelId, STREAM_WAITS } from '../../src/services/api-client';

// Regression coverage for the bug hit while testing MLX + a local RAG
// embedding model side by side: mlx_lm.server's /v1/models scans the user's
// WHOLE Hugging Face cache (not just the model loaded via --model), so an
// unrelated cached model (e.g. an embedding model) can show up before the
// one actually running. resolveModelId must never swap out an explicit,
// correct model id typed by the user for something else on that list.
describe('resolveModelId', () => {
  let server: http.Server;
  let baseUrl: string;
  let modelIds: string[] = [];

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ data: modelIds.map((id) => ({ id, object: 'model' })) }));
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    baseUrl = `http://127.0.0.1:${port}/v1/chat/completions`;
  });

  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it('keeps the explicitly typed id even when an unrelated model is first in the cache scan', async () => {
    // e.g. an embedding model downloaded for RAG shows up before the chat model
    modelIds = ['mlx-community/all-MiniLM-L6-v2-4bit', 'mlx-community/Qwen2.5-Coder-14B-Instruct-4bit'];
    const resolved = await resolveModelId(baseUrl, {}, 'mlx-community/Qwen2.5-Coder-14B-Instruct-4bit');
    expect(resolved).toBe('mlx-community/Qwen2.5-Coder-14B-Instruct-4bit');
  });

  it('fills in a missing "org/" prefix by matching against the server list', async () => {
    modelIds = ['mlx-community/all-MiniLM-L6-v2-4bit', 'mlx-community/Qwen2.5-Coder-14B-Instruct-4bit'];
    const resolved = await resolveModelId(baseUrl, {}, 'Qwen2.5-Coder-14B-Instruct-4bit');
    expect(resolved).toBe('mlx-community/Qwen2.5-Coder-14B-Instruct-4bit');
  });

  it('falls back to the first server model when the field is left empty', async () => {
    modelIds = ['mlx-community/Qwen2.5-Coder-14B-Instruct-4bit'];
    const resolved = await resolveModelId(baseUrl, {}, '');
    expect(resolved).toBe('mlx-community/Qwen2.5-Coder-14B-Instruct-4bit');
  });

  it('returns the typed id verbatim when the server has no match at all', async () => {
    modelIds = ['mlx-community/all-MiniLM-L6-v2-4bit'];
    const resolved = await resolveModelId(baseUrl, {}, 'mlx-community/some-other-model');
    expect(resolved).toBe('mlx-community/some-other-model');
  });
});

describe('describeError', () => {
  it('explica conexao recusada em localhost, que chega sem mensagem', () => {
    const refused = (ip: string) => new Error(`connect ECONNREFUSED ${ip}:1234`);
    const e = Object.assign(new Error(''), { code: 'ECONNREFUSED', errors: [refused('::1'), refused('127.0.0.1')] });
    expect(classifyApiError(describeError(e)).reason).toBe('connection');
    expect(classifyApiError(describeError(Object.assign(new Error(''), { code: 'ECONNREFUSED' }))).reason).toBe('connection');
  });
  it('nunca fica vazio', () => expect(describeError(new Error(''))).toBe('Error'));
});

describe('espera do modelo local lento', () => {
  const normal = { ...STREAM_WAITS };
  let server: http.Server, url: string, play: (send: (delta: object) => void, end: () => void) => void;
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      req.resume();
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      play(delta => res.write(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`), () => res.end('data: [DONE]\n\n'));
    });
    await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
    url = `http://127.0.0.1:${(server.address() as any).port}/v1/chat/completions`;
  });
  beforeEach(() => Object.assign(STREAM_WAITS, { first: 1500, idle: 200, notice: 100 }));
  afterEach(() => Object.assign(STREAM_WAITS, normal));
  afterAll(() => { server.closeAllConnections(); return new Promise<void>(r => server.close(() => r())); });
  const ask = (seen: number[] = []) => callAI(url, {}, [{ role: 'user', content: 'oi' }], [], 'm', undefined, () => {}, undefined, false, s => seen.push(s));

  it('le o pedido por mais tempo que o limite entre pedacos: espera, avisa e responde', async () => {
    const seen: number[] = [];
    play = (send, end) => { send({ role: 'assistant', content: '' }); setTimeout(() => { send({ content: 'Pronto' }); end(); }, 600); };
    expect((await ask(seen)).responseText).toBe('Pronto');
    const count = seen.length;
    expect(count).toBeGreaterThanOrEqual(2);
    await new Promise(r => setTimeout(r, 250));
    expect(seen).toHaveLength(count); // os avisos param quando a resposta chega
  });
  it('nunca responde: desiste no limite longo', async () => {
    const t0 = Date.now();
    play = send => send({ role: 'assistant', content: '' });
    expect((await ask()).errorReason).toBe('timeout');
    expect(Date.now() - t0).toBeGreaterThanOrEqual(1400);
  });
  it('travou depois de comecar: vale o limite curto', async () => {
    const t0 = Date.now();
    play = send => send({ reasoning_content: 'pensando' });
    expect((await ask()).errorReason).toBe('timeout');
    expect(Date.now() - t0).toBeLessThan(1200);
  });
});
