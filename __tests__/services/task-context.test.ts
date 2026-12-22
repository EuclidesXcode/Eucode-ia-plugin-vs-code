import { RoundMessage, TaskContext } from '../../src/services/task-context';

describe('TaskContext', () => {
    const pair = (ctx: TaskContext, n: number, size = 1500): RoundMessage[] => {
        const text = `resultado ${n} ${'x'.repeat(size)} fim${n}`;
        const tool: RoundMessage = { role: 'tool', content: text, tool_call_id: `c${n}` };
        ctx.link(tool, ctx.store(text));
        return [{ role: 'assistant', content: null, tool_calls: [{ id: `c${n}`, function: { name: 'read_local_file', arguments: `{"filePath":"f${n}"}` } }] }, tool];
    };
    const setup = () => {
        const ctx = new TaskContext(4096);
        const note = ctx.pin({ role: 'user', content: 'NOVA MENSAGEM' });
        const messages: RoundMessage[] = [{ role: 'system', content: 's' }, { role: 'user', content: 'PEDIDO' },
            ...pair(ctx, 1), ...pair(ctx, 2), note, ...[3, 4, 5, 6, 7, 8].flatMap(n => pair(ctx, n))];
        return { ctx, messages, note };
    };

    it('resume o antigo, mantem pedidos do usuario e as etapas recentes, sem pares quebrados', async () => {
        const { ctx, messages, note } = setup();
        expect(ctx.isFull(messages, 0)).toBe(true);
        const summarize = jest.fn(async (_s: string, _u: string) => 'RESUMO DO MODELO');
        expect(await ctx.compact(messages, 1, 0, summarize)).toBe(true);
        expect(ctx.isFull(messages, 0)).toBe(false);
        expect(messages[1].content).toBe('PEDIDO');
        expect(messages).toContain(note);
        expect(messages[messages.length - 1].content).toContain('fim8');
        messages.forEach((m, i) => { if (m.role === 'tool') { expect(messages[i - 1].tool_calls).toBeTruthy(); } });
        expect(summarize.mock.calls[0][1]).toContain('resultado 1');
        expect(ctx.block()).toContain('RESUMO DO MODELO');
        expect(ctx.block()).toMatch(/#1 read_local_file/);
    });

    it('sem resumo do modelo, registra as etapas e respeita o teto', async () => {
        const { ctx, messages } = setup();
        await ctx.compact(messages, 1, 0, async () => null);
        expect(ctx.summary).toContain('#1 read_local_file');
        for (let i = 0; i < 30; i++) {
            messages.push(...pair(ctx, 100 + i));
            await ctx.compact(messages, 1, 0, null, true);
        }
        expect(ctx.summary.length).toBeLessThanOrEqual(ctx.maxSummary + 10);
        expect(ctx.summary).toContain('f128');
    });

    it('recall devolve a saida inteira em partes e filtra linhas', () => {
        const ctx = new TaskContext(4096);
        const text = Array.from({ length: 500 }, (_, i) => `linha ${i}`).join('\n');
        const id = ctx.store(text);
        let all = '', offset = 0;
        for (;;) {
            const out = ctx.recall({ id, offset }, 1000);
            const next = out.match(/"offset":(\d+)/);
            all += out.replace(/\n\[Faltam[\s\S]*$/, '');
            if (!next) { break; }
            offset = Number(next[1]);
        }
        expect(all).toBe(text);
        expect(ctx.recall({ id: `#${id}`, query: 'LINHA 499' }, 1000)).toBe('500: linha 499');
        expect(ctx.recall({ id: 99 }, 1000)).toContain('[ERROR]');
    });

    it('o estado salvo para a proxima mensagem nao cita saidas que ja sumiram', async () => {
        const { ctx, messages } = setup();
        await ctx.compact(messages, 1, 0, async () => 'RESUMO');
        const s = ctx.snapshot('faca X', messages, 1);
        expect(s).toContain('Pedido: faca X');
        expect(s).toContain('RESUMO');
        expect(s).not.toMatch(/#\d/);
        expect(new TaskContext(4096).snapshot('oi', [{ role: 'user', content: 'oi' }], 0)).toBe('');
    });
});
