import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { addServers, extractSecrets, parsePairs, parseSnippet, removeServer, secretIds, setServerDisabled, splitCommandLine } from '../../src/services/mcp-config-store';

let dir: string;
let file: string;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-store-')); file = path.join(dir, 'sub', 'mcp.json'); });
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));
const read = () => JSON.parse(fs.readFileSync(file, 'utf8'));

describe('edicao do mcp.json', () => {
    it('cria o arquivo e preserva o que ja existia', () => {
        addServers(file, { a: { command: 'node' } });
        fs.writeFileSync(file, JSON.stringify({ outro: 1, ...read() }));
        addServers(file, { b: { url: 'http://localhost/mcp' } });
        setServerDisabled(file, 'a', true);
        expect(read()).toEqual({ outro: 1, mcpServers: { a: { command: 'node', disabled: true }, b: { url: 'http://localhost/mcp' } } });
        setServerDisabled(file, 'a', false);
        expect(removeServer(file, 'b')).toEqual({ url: 'http://localhost/mcp' });
        expect(read()).toEqual({ outro: 1, mcpServers: { a: { command: 'node' } } });
        expect(removeServer(file, 'nada')).toBeNull();
    });

    it('recusa JSON invalido, nome repetido e servidor invalido sem tocar no arquivo', () => {
        addServers(file, { a: { command: 'node' } });
        const before = fs.readFileSync(file, 'utf8');
        expect(() => addServers(file, { a: { command: 'x' } })).toThrow('Ja existe');
        expect(() => addServers(file, { b: { command: 'x' }, c: {} })).toThrow();
        expect(() => addServers(file, { '../x': { command: 'x' } })).toThrow('Nome invalido');
        expect(fs.readFileSync(file, 'utf8')).toBe(before);
        fs.writeFileSync(file, '{ quebrado');
        expect(() => addServers(file, { b: { command: 'x' } })).toThrow('JSON invalido');
        expect(fs.readFileSync(file, 'utf8')).toBe('{ quebrado');
    });
});

describe('leitura do formulario', () => {
    it('separa a linha de comando respeitando aspas e barras do Windows', () => {
        expect(splitCommandLine('node "C:\\Meus Projetos\\mcp\\index.js" --a=1 ""')).toEqual(['node', 'C:\\Meus Projetos\\mcp\\index.js', '--a=1', '']);
        expect(() => splitCommandLine('node "x')).toThrow('Aspas');
    });

    it('le pares e avisa sem repetir o valor da linha', () => {
        expect(parsePairs('A=1=2\n\n B = x ', '=')).toEqual({ A: '1=2', B: 'x' });
        expect(parsePairs('Authorization: Bearer x:y', ':')).toEqual({ Authorization: 'Bearer x:y' });
        expect(() => parsePairs('segredo-solto', '=')).toThrow(/^(?!.*segredo-solto)/);
    });

    it('aceita os formatos de JSON dos READMEs', () => {
        const map = { a: { command: 'npx' } };
        for (const text of [{ mcpServers: map }, { servers: map }, map].map(v => JSON.stringify(v))) { expect(parseSnippet(text)).toEqual(map); }
        expect(parseSnippet('"a": { "command": "npx" },')).toEqual(map);
        expect(() => parseSnippet('{"command":"npx"}')).toThrow('nome');
        expect(() => parseSnippet('{}')).toThrow('Nenhum');
        expect(() => parseSnippet('{"a":{"command":"x","env":{"K":"${input:k}"}}}')).toThrow('input');
    });
});

it('tira os segredos do arquivo e mantem o que nao e segredo', () => {
    const { config, secrets } = extractSecrets('srv', {
        command: 'x', env: { API_KEY: 'abc', MODO: 'teste', TOKEN: '${env:TOKEN}', ID: 'z' }, headers: { Authorization: 'Bearer q' },
    }, ['ID']);
    expect(secrets).toEqual({ 'srv/API_KEY': 'abc', 'srv/ID': 'z', 'srv/Authorization': 'Bearer q' });
    expect(config.env).toEqual({ API_KEY: '${secret:srv/API_KEY}', MODO: 'teste', TOKEN: '${env:TOKEN}', ID: '${secret:srv/ID}' });
    expect(secretIds(config).sort()).toEqual(['srv/API_KEY', 'srv/Authorization', 'srv/ID']);
});
