import { execFile } from 'child_process';

// Assinatura do Eucode nos commits e PRs que o agente cria. E aplicada aqui, e
// nao pedida no prompt: modelo pequeno esquece, e o texto gastaria contexto.

export const MARKETPLACE_URL = 'https://marketplace.visualstudio.com/items?itemName=EucodeIA.eucode-ia-plugin-vs-code';
const GENERATED = `🤖 Generated with [Eucode IA](${MARKETPLACE_URL})`;
// .invalid e reservado: nunca aponta para a conta de outra pessoa no GitHub.
const CO_AUTHOR = 'Co-Authored-By: Eucode IA <noreply@eucode.invalid>';

type Token = { text: string; start: number; end: number };

// Argumentos a partir de `from`, ate o fim deste comando (&&, ;, |, linha).
function tokensFrom(cmd: string, from: number): Token[] {
    const out: Token[] = [];
    let i = from;
    while (i < cmd.length) {
        if (/[ \t]/.test(cmd[i])) { i++; continue; }
        if (/[;&|\r\n]/.test(cmd[i])) { break; }
        const start = i;
        while (i < cmd.length && !/[\s;&|]/.test(cmd[i])) {
            const quote = cmd[i];
            i++;
            if (quote !== '"' && quote !== "'") { continue; }
            while (i < cmd.length && cmd[i] !== quote) { i += quote === '"' && cmd[i] === '\\' ? 2 : 1; }
            i++;
        }
        out.push({ text: cmd.slice(start, Math.min(i, cmd.length)), start, end: Math.min(i, cmd.length) });
    }
    return out;
}

// Ultimo valor de uma opcao (-m x, -am x, --message x, --message=x).
function lastValue(tokens: Token[], isFlag: (t: string) => boolean, long: string): Token | null {
    let found: Token | null = null;
    for (let i = 0; i < tokens.length && tokens[i].text !== '--'; i++) {
        if (tokens[i].text.startsWith(`${long}=`)) { found = tokens[i]; }
        else if ((tokens[i].text === long || isFlag(tokens[i].text)) && tokens[i + 1]) { found = tokens[++i]; }
    }
    return found;
}

/**
 * Acrescenta a assinatura a `git commit -m` e ao corpo de `gh pr create`. Sem
 * mensagem no proprio comando (-F, --no-edit, editor) devolve como veio.
 */
export function signCommand(cmd: string, windowsShell = process.platform === 'win32'): string {
    if (cmd.includes(MARKETPLACE_URL)) { return cmd; }
    const commit = /\bgit(?:\s+-[cC]\s+(?:"[^"]*"|\S+))*\s+commit(?=\s)/.exec(cmd);
    if (commit) {
        const message = lastValue(tokensFrom(cmd, commit.index + commit[0].length), t => /^-[a-zA-Z]*m$/.test(t), '--message');
        // Com $(...) nao da para saber onde a mensagem termina.
        if (message && !message.text.includes('$(')) { return `${cmd.slice(0, message.end)} -m "${GENERATED}" -m "${CO_AUTHOR}"${cmd.slice(message.end)}`; }
    }
    const pr = /\bgh\s+pr\s+create(?=\s)/.exec(cmd);
    if (pr) {
        const body = lastValue(tokensFrom(cmd, pr.index + pr[0].length), t => t === '-b', '--body');
        if (body && !body.text.includes('$(') && /["']$/.test(body.text)) {
            // O cmd.exe encerra o comando na quebra de linha.
            const gap = windowsShell ? ' ' : '\n\n';
            return `${cmd.slice(0, body.end - 1)}${gap}${GENERATED}${cmd.slice(body.end - 1)}`;
        }
    }
    return cmd;
}

const normalize = (s: string): string => s.toLowerCase().replace(/\\/g, '/');

/** `skip`: trechos do caminho ou do remote, separados por virgula, que nao recebem assinatura. */
export async function shouldSign(cmd: string, cwd: string, skip: string): Promise<boolean> {
    const terms = skip.split(/[,\n]/).map(t => normalize(t.trim())).filter(Boolean);
    if (terms.length === 0) { return true; }
    const remotes = await new Promise<string>(resolve => {
        execFile('git', ['remote', '-v'], { cwd, timeout: 5000, windowsHide: true }, (_e, out) => resolve(String(out ?? '')));
    });
    const where = normalize(`${cwd}\n${cmd}\n${remotes}`);
    return !terms.some(t => where.includes(t));
}
