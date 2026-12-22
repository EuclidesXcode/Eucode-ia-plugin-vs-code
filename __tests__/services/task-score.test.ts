import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { asksForCli, HAND_OFF_ABOVE, requestToScore, scoreTask } from '../../src/services/task-score';

describe('nota do tamanho da tarefa', () => {
    const root = os.tmpdir();
    const idle = { planItems: 0, filesChanged: 0, steps: 0, modelMinutes: 0 };
    const score = (t: string, w = {}) => scoreTask(t, root, { ...idle, ...w }).score;

    it.each([
        'Refatore todos os componentes para usar o tema novo',
        'Migre o projeto de JavaScript para TypeScript',
        'Crie um sistema de login com dashboard, API, tabelas no banco e testes',
        'Reescreva a aplicação do zero em Next.js',
        'Quero um app de vendas: tela de produtos, carrinho, pagamento com Pix, API e banco de dados',
    ])('grande, vai para o CLI: %s', t => expect(score(t)).toBeGreaterThan(HAND_OFF_ABOVE));

    it.each([
        'Quero só acertar a paleta de cores do chat, usa a mesma paleta da plataforma, resposta da IA em laranja e o usuario azul, o mesmo tom da plataforma, depois pode commitar tudo',
        'Corrija o erro de login', 'O botao Enviar nao faz nada', 'Crie uma função que soma dois números',
        'Esse projeto tem testes unitários?', 'Explique a arquitetura do sistema inteiro, todos os módulos, API, banco e telas',
        'Commita e sobe o projeto', 'Rode todos os testes do projeto', 'oi', 'Refatore a função soma', 'Crie uma tela de contato',
    ])('fica no modelo local: %s', t => expect(score(t)).toBeLessThanOrEqual(HAND_OFF_ABOVE));

    it('fica entre 1 e 10 e diz os motivos', () => {
        const max = scoreTask('Migre o sistema inteiro do zero: telas, api, banco, login, docker e pagamentos. '.repeat(30), root, { planItems: 20, filesChanged: 30, steps: 200, modelMinutes: 90 });
        expect(max.score).toBe(10);
        expect(max.reasons).toHaveLength(3);
        expect(score('so troque a cor')).toBe(1);
    });

    it('o trabalho medido sobe a nota de um pedido que parecia medio', () => {
        const t = 'Crie uma tela de chat flutuante';
        expect(score(t)).toBeLessThanOrEqual(4);
        expect(score(t, { planItems: 6, modelMinutes: 16 })).toBeGreaterThan(HAND_OFF_ABOVE);
        expect(score('Corrija o chat', { planItems: 3, filesChanged: 1, steps: 10, modelMinutes: 5 })).toBeLessThan(4);
    });

    it('pedido curto que demora muda de mao; ajuste rapido nao', () => {
        const t = 'Preciso que o chat fique flutuante sobrepondo tudo, e que o chat funcione, com a formatação de texto correta';
        expect(score(t)).toBe(3);
        expect(score(t, { planItems: 5, filesChanged: 3, modelMinutes: 9 })).toBeGreaterThan(HAND_OFF_ABOVE);
        expect(score(t, { modelMinutes: 16 })).toBeGreaterThan(HAND_OFF_ABOVE);
        expect(score('so troque a cor do botao', { planItems: 2, filesChanged: 2, steps: 12, modelMinutes: 6 })).toBeLessThan(5);
    });

    it('arquivos citados contam pelo tamanho real, so dentro do projeto', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nota-'));
        try {
            for (const f of ['a.ts', 'b.ts', 'c.ts']) { fs.writeFileSync(path.join(dir, f), 'x'.repeat(30_000)); }
            const t = 'ajuste a.ts, b.ts e c.ts';
            expect(scoreTask(t, dir).score).toBe(scoreTask('ajuste x.ts, y.ts e z.ts', dir).score + 3);
            expect(scoreTask(`ajuste ${path.join(dir, 'a.ts')}`, path.join(dir, 'outro')).reasons).toEqual([]);
        } finally { fs.rmSync(dir, { recursive: true }); }
    });

    it('"continua" vale pelo ultimo pedido de verdade', () => {
        const before = ['Migre o projeto para TypeScript', 'continue', 'Consegue dar sequencia agora?'];
        expect(score(requestToScore('Continua a tarefa', before))).toBeGreaterThan(HAND_OFF_ABOVE);
        expect(requestToScore('corrija o titulo', before)).toBe('corrija o titulo');
    });

    it('reconhece o pedido explicito do CLI', () => {
        for (const t of ['Continua a tarefa e usa o Claude, ja que a tarefa é grande', 'faça com o Codex', 'manda pro claude', 'pode utilizar a CLI']) { expect([t, asksForCli(t)]).toEqual([t, true]); }
        for (const t of ['não use o Claude', 'faça sem o codex', 'leia o CLAUDE.md', 'atualize com o CLAUDE.md novo', 'como usar o claude?', 'crie a tela', 'crie um chat integrado com o Claude']) { expect([t, asksForCli(t)]).toEqual([t, false]); }
    });
});
