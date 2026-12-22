import { hasToolCallMarkup, normalizeToolCall, parseGemmaToolCall } from '../../src/agent/text-tool-call';

describe('chamada de ferramenta escrita em texto', () => {
    it('le o formato do Gemma', () => {
        expect(parseGemmaToolCall('<|tool_call>call:read_file{path: "src/components/chat/ChatWindow.tsx"}<tool_call|>')?.function)
            .toEqual({ name: 'read_file', arguments: { path: 'src/components/chat/ChatWindow.tsx' } });
        expect(parseGemmaToolCall('Vou ver.\n<|tool_call>call:write_local_file{content:<|"|>a = {"b": 1}\n"x"<|"|>,filePath:<|"|>a.ts<|"|>}<tool_call|>')?.function.arguments)
            .toEqual({ content: 'a = {"b": 1}\n"x"', filePath: 'a.ts' });
        expect(parseGemmaToolCall('<|tool_call|>call:x{"a": [1, true, {b: null}], c: "l1\nl2"}<|/tool_call|>')?.function.arguments)
            .toEqual({ a: [1, true, { b: null }], c: 'l1\nl2' });
    });
    it('recusa chamada cortada', () => {
        for (const t of ['<|tool_call>call:read_file{path: "src/a', '<|tool_call>call:w{content:<|"|>abc', '<|tool_call>call:x{a:[1,', 'call:x{}']) { expect([t, parseGemmaToolCall(t)]).toEqual([t, null]); }
    });
    it('percebe marcacao fora de codigo', () => {
        expect(hasToolCallMarkup('<|tool_call>call:read')).toBe(true);
        expect(hasToolCallMarkup('O token `<|tool_call>` abre a chamada.')).toBe(false);
    });
    it('troca nomes de outros agentes sem mexer nos certos', () => {
        const known = new Set(['read_local_file', 'run_command']);
        const n = (name: string, args: object) => normalizeToolCall({ function: { name, arguments: args as any } }, known).function;
        expect(n('read_file', { path: 'a' })).toEqual({ name: 'read_local_file', arguments: { filePath: 'a' } });
        expect(n('run_command', { command: 'ls', cmd: 'x' })).toEqual({ name: 'run_command', arguments: { command: 'ls', cmd: 'x' } });
        expect(n('mcp__a__read', { path: 'a' })).toEqual({ name: 'mcp__a__read', arguments: { path: 'a' } });
    });
});
