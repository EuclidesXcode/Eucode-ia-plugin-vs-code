import { ToolCall } from '../services/api-client';

// Chamada de ferramenta que saiu como texto no formato nativo do Gemma, quando
// o servidor nao a reconhece:
//   <|tool_call>call:read_file{path: "src/a.ts"}<tool_call|>
// O valor de texto vem entre aspas ou entre os tokens <|"|>.

const START = /<\|?tool_call\|?>\s*call:\s*([\w.-]+)\s*(?=\{)/;
const QUOTE = '<|"|>';

/** Sobrou marcacao de chamada de ferramenta no texto? Isso nunca e resposta. */
export const hasToolCallMarkup = (text: string): boolean => /<\|?\/?tool_call\|?>/.test(text.replace(/```[\s\S]*?```|`[^`\n]*`/g, ''));

const NAMES: Record<string, string> = {
    read_file: 'read_local_file', open_file: 'read_local_file', view_file: 'read_local_file',
    write_file: 'write_local_file', create_file: 'write_local_file',
    replace_in_file: 'edit_file', str_replace: 'edit_file',
    list_dir: 'list_directory', list_files: 'list_directory',
    search_files: 'search_in_workspace', grep: 'search_in_workspace',
    execute_command: 'run_command', run_shell_command: 'run_command', run_terminal_command: 'run_command', bash: 'run_command', shell: 'run_command',
};
const FILE = ['path', 'file', 'file_path', 'filepath', 'filename'];
const DIR = ['path', 'dir', 'directory', 'dir_path', 'dirpath'];
const ARGS: Record<string, Record<string, string[]>> = {
    read_local_file: { filePath: FILE },
    write_local_file: { filePath: FILE, content: ['contents', 'text'] },
    edit_file: { filePath: FILE, old_string: ['old_str', 'oldString', 'old_text'], new_string: ['new_str', 'newString', 'new_text'] },
    list_directory: { dirPath: DIR },
    search_in_workspace: { query: ['pattern', 'search'], dirPath: DIR },
    run_command: { command: ['cmd'] },
};

/** Troca nomes de outros agentes (read_file, path) pelos daqui. */
export function normalizeToolCall(call: ToolCall, known: Set<string>): ToolCall {
    const given = call.function.name;
    const name = known.has(given) ? given : known.has(NAMES[given]) ? NAMES[given] : given;
    const args = { ...call.function.arguments };
    for (const [want, aliases] of Object.entries(known.has(name) ? ARGS[name] ?? {} : {})) {
        const from = args[want] === undefined ? aliases.find(a => args[a] !== undefined) : undefined;
        if (from) { args[want] = args[from]; delete args[from]; }
    }
    return { ...call, function: { name, arguments: args } };
}

export function parseGemmaToolCall(text: string): ToolCall | null {
    const m = START.exec(text);
    if (!m) { return null; }
    try {
        const args = new Reader(text, m.index + m[0].length).value();
        return { function: { name: m[1], arguments: args as Record<string, unknown> } };
    } catch { return null; }
}

/** JSON com chaves sem aspas e textos entre <|"|>. Lanca se estiver cortado. */
class Reader {
    constructor(private readonly s: string, private i: number) {}

    private space(): void { while (/\s/.test(this.s[this.i] ?? '')) { this.i++; } }
    private eat(token: string): boolean {
        this.space();
        if (!this.s.startsWith(token, this.i)) { return false; }
        this.i += token.length;
        return true;
    }
    private match(re: RegExp): string | null {
        this.space();
        re.lastIndex = this.i;
        const m = re.exec(this.s);
        if (m) { this.i += m[0].length; }
        return m && m[0];
    }
    private text(): string | null {
        if (this.eat(QUOTE)) {
            const end = this.s.indexOf(QUOTE, this.i);
            if (end < 0) { throw new Error('texto cortado'); }
            const value = this.s.slice(this.i, end);
            this.i = end + QUOTE.length;
            return value;
        }
        const raw = this.match(/"(?:[^"\\]|\\[\s\S])*"/y);
        if (raw === null) { return null; }
        // Quebra de linha crua dentro das aspas nao e JSON valido.
        return JSON.parse(raw.replace(/\r/g, '\\r').replace(/\n/g, '\\n').replace(/\t/g, '\\t'));
    }
    value(): unknown {
        if (this.eat('{')) {
            const out: Record<string, unknown> = {};
            while (!this.eat('}')) {
                const key = this.text() ?? this.match(/[\w.-]+/y);
                if (key === null || !this.eat(':')) { throw new Error('chave invalida'); }
                out[key] = this.value();
                this.eat(',');
            }
            return out;
        }
        if (this.eat('[')) {
            const out: unknown[] = [];
            while (!this.eat(']')) { out.push(this.value()); this.eat(','); }
            return out;
        }
        const text = this.text();
        if (text !== null) { return text; }
        const word = this.match(/true|false|null|-?\d+(?:\.\d+)?/y);
        if (word === null) { throw new Error('valor invalido'); }
        return JSON.parse(word);
    }
}
