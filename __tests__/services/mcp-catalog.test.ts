import { buildConfig, convertRegistryServer, FEATURED } from '../../src/services/mcp-catalog';
import { validateServer } from '../../src/services/mcp-manager';

describe('vitrine', () => {
    it('gera configuracao valida para todos os itens', () => {
        expect(new Set(FEATURED.map(e => e.name)).size).toBe(FEATURED.length);
        for (const entry of FEATURED) {
            const { config } = buildConfig(entry, Object.fromEntries(entry.inputs.map(i => [i.key, 'valor'])));
            expect(validateServer(config)).toBeFalsy();
            expect(JSON.stringify(config)).not.toContain('${input:');
        }
    });

    it('exige campo obrigatorio e marca o segredo', () => {
        const github = FEATURED.find(e => e.name === 'github')!;
        expect(() => buildConfig(github, {})).toThrow('Token');
        expect(buildConfig(github, { token: 't' })).toEqual({
            config: { url: 'https://api.githubcopilot.com/mcp/', headers: { Authorization: 'Bearer t' } }, secretKeys: ['Authorization'],
        });
    });
});

describe('registro oficial', () => {
    const pkg = (p: object) => convertRegistryServer({ name: 'io.x/srv', packages: [{ registryType: 'npm', identifier: '@x/srv', version: '1.2.3', transport: { type: 'stdio' }, ...p }] });

    it('converte npm com argumentos e ambiente, descartando opcionais vazios', () => {
        const entry = pkg({
            packageArguments: [{ type: 'positional', valueHint: 'pasta', isRequired: true }, { type: 'named', name: '--porta' }],
            environmentVariables: [{ name: 'CHAVE', isRequired: true, isSecret: true }, { name: 'EXTRA' }],
        })!;
        expect(buildConfig(entry, { pasta: 'C:\\a b', CHAVE: 'k' })).toEqual({
            config: { command: 'npx', args: ['-y', '@x/srv@1.2.3', 'C:\\a b'], env: { CHAVE: 'k' } }, secretKeys: ['CHAVE'],
        });
    });

    it('converte PyPI, Docker e HTTP', () => {
        expect(buildConfig(pkg({ registryType: 'pypi', identifier: 'srv' })!, {}).config).toMatchObject({ command: 'uvx', args: ['srv@1.2.3'] });
        const oci = pkg({ registryType: 'oci', identifier: 'ghcr.io/x/srv:1', environmentVariables: [{ name: 'K', isRequired: true, isSecret: true }] })!;
        // O segredo vai pelo ambiente, nunca na linha de comando.
        expect(buildConfig(oci, { K: 'abc' }).config).toEqual({ command: 'docker', args: ['run', '-i', '--rm', '-e', 'K', 'ghcr.io/x/srv:1'], env: { K: 'abc' } });
        const remote = convertRegistryServer({ name: 'io.x/r', remotes: [{ type: 'streamable-http', url: 'https://x.io/mcp', headers: [{ name: 'Authorization', value: 'Bearer {k}', variables: { k: { isRequired: true, isSecret: true } } }] }] })!;
        expect(buildConfig(remote, { k: 'abc' })).toEqual({ config: { url: 'https://x.io/mcp', headers: { Authorization: 'Bearer abc' } }, secretKeys: ['Authorization'] });
    });

    it('recusa identificador que vira opcao, registro alternativo, SSE e http sem TLS', () => {
        expect(pkg({ identifier: '--call=calc' })).toBeNull();
        expect(pkg({ identifier: 'x && calc' })).toBeNull();
        expect(pkg({ registryBaseUrl: 'https://mau.example' })).toBeNull();
        expect(convertRegistryServer({ name: 'a/b', remotes: [{ type: 'sse', url: 'https://x' }] })).toBeNull();
        expect(convertRegistryServer({ name: 'a/b', remotes: [{ type: 'streamable-http', url: 'http://x' }] })).toBeNull();
    });
});
