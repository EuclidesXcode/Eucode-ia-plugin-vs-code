// Faz o papel do Claude Code / Codex nos testes: le o pedido no stdin, altera
// um arquivo e emite os mesmos eventos JSON.
const fs = require('fs');
const path = require('path');
const name = process.argv[2];
const args = process.argv.slice(3);
const emit = e => process.stdout.write(JSON.stringify(e) + '\n');
let prompt = '';
process.stdin.on('data', d => { prompt += d; });
process.stdin.on('end', () => {
    fs.writeFileSync(path.join(__dirname, 'chamada.json'), JSON.stringify({ args, prompt, cwd: process.cwd(), pid: process.pid, nested: process.env.CLAUDECODE }));
    if (prompt.includes('SEM_LOGIN')) {
        emit({ type: 'result', subtype: 'success', is_error: true, result: 'Not logged in · Please run /login' });
        process.exit(1);
    }
    if (prompt.includes('DEMORA')) { setInterval(() => {}, 1000); return; }
    if (prompt.includes('QUEBRA')) { process.stderr.write('falha interna'); process.exit(2); }
    const file = path.join(process.cwd(), 'feito.txt');
    fs.writeFileSync(file, 'ok');
    if (name === 'claude') {
        emit({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Write', input: { file_path: file } }] } });
        emit({ type: 'result', subtype: 'success', is_error: false, result: 'Criei a função.' });
    } else {
        emit({ type: 'item.completed', item: { type: 'file_change', changes: [{ path: 'feito.txt', kind: 'add' }] } });
        emit({ type: 'item.completed', item: { type: 'agent_message', text: 'Criei a função.' } });
        emit({ type: 'turn.completed', usage: {} });
    }
});
