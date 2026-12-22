// Servidor MCP minimo sobre stdio, em JS puro, para os testes.
const readline = require('readline');
const send = (m) => process.stdout.write(JSON.stringify(m) + '\n');

console.log('log solto no stdout, fora do protocolo');
console.error('subindo');

const TOOLS = [
    { name: 'echo', description: 'Devolve os argumentos', inputSchema: { type: 'object', properties: { text: { type: 'string' } } } },
    { name: 'env-args', description: 'Mostra env e argv' },
    { name: 'fail', description: 'Sempre falha' },
    { name: 'hang', description: 'Nunca responde' },
    { name: 'die', description: 'Encerra o processo' },
];

readline.createInterface({ input: process.stdin }).on('line', (line) => {
    const { id, method, params } = JSON.parse(line);
    const reply = (result) => send({ jsonrpc: '2.0', id, result });
    if (method === 'initialize') {
        return reply({ protocolVersion: process.env.FAKE_VERSION || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'fake', version: '1' } });
    }
    if (method === 'tools/list') {
        // Paginado: 3 na primeira pagina, o resto na segunda.
        return params.cursor ? reply({ tools: TOOLS.slice(3) }) : reply({ tools: TOOLS.slice(0, 3), nextCursor: 'p2' });
    }
    if (method !== 'tools/call') { return; }
    const text = (t, isError) => reply({ content: [{ type: 'text', text: t }], isError });
    switch (params.name) {
        case 'echo': return text(JSON.stringify(params.arguments));
        case 'env-args': return text(JSON.stringify({ token: process.env.FAKE_TOKEN, argv: process.argv.slice(2), pid: process.pid }));
        case 'fail': return text('deu ruim', true);
        case 'die': return process.exit(3);
    }
});
