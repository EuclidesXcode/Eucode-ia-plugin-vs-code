import { extractPlan } from '../../src/agent/plan-parser';

describe('extractPlan', () => {
    it('le o plano com itens em negrito', () => {
        expect(extractPlan('Vou usar a `react-markdown`.\n\n**Plano de Ação:**\n\n1. **Instalação**: Instalar `react-markdown` e `remark-gfm`.\n2. **Implementação**: Atualizar o `ChatWindow.tsx`.\n3. **Estilização**: Garantir o CSS.\n\nPrimeiro, vamos instalar:')).toEqual([
            'Instalação: Instalar react-markdown e remark-gfm', 'Implementação: Atualizar o ChatWindow.tsx', 'Estilização: Garantir o CSS']);
    });
    it('le "vou realizar as seguintes alteracoes" e marcadores', () => {
        expect(extractPlan('Vou realizar as seguintes alterações em `a.tsx`:\n1. Importar X.\n   - detalhe\n2. Trocar Y.')).toEqual(['Importar X', 'Trocar Y']);
        expect(extractPlan('### Próximos passos\n- [ ] Criar rota\n- [ ] Criar tela')).toEqual(['Criar rota', 'Criar tela']);
    });
    it.each(['O projeto usa:\n1. React\n2. Vite', 'Vou ajustar o arquivo.', 'Plano:\n1. So um item', '```\nPlano:\n1. a1a\n2. b2b\n```'])('ignora o que nao e plano: %s', t => expect(extractPlan(t)).toEqual([]));
});
