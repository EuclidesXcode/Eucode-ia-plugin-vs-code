# Changelog

## 1.5.0

- **Tarefas grandes vao para o CLI** — com o Reforco por CLI ligado, cada tarefa recebe uma nota de 1 a 10 pelo tamanho. Acima de 7, o Claude Code ou o Codex faz o trabalho e o modelo local confere com build e testes
- **A nota acompanha o trabalho** — ela e recalculada a cada passo, com o plano, os arquivos alterados e o tempo gasto. Uma tarefa que se mostra grande passa para o CLI no meio, com o que ja foi feito
- **Voce ve o motivo** — a nota e as razoes aparecem no chat e no pedido de aprovacao
- **Voce decide** — escreva "usa o Claude" para entregar uma tarefa menor, ou "nao use o Claude" para manter tudo local. Com o reforco desligado, nada muda
- O CLI agora tem ate 45 minutos por tarefa (antes, 20)

## 1.4.2

- **Correcao: "O modelo demorou demais para responder"** — o Eucode desistia depois de 2 minutos, mesmo com o modelo local ainda lendo o pedido. Agora ele espera ate 15 minutos pelo inicio da resposta, e voce pode parar quando quiser
- **Aviso de lentidao** — durante a espera, mostra ha quanto tempo o modelo esta lendo o pedido. Se a janela carregada for grande demais para a memoria, diz o tamanho e o que ajustar no LM Studio

## 1.4.1

- **AUTO de volta a vista** — o botao **Auto** fica na barra da caixa de mensagem: um clique e o agente edita e executa sem pedir aprovacao. Antes estava escondido dentro do botao Dev
- **Vale na hora** — ligar ou desligar funciona tambem com a tarefa em andamento
- **Fica ligado** — a escolha e lembrada por projeto, mesmo depois de recarregar a janela
- **Aceitar tudo (AUTO)** — novo botao no cartao de aprovacao: aceita a alteracao e liga o AUTO
- **Continuar tarefa** agora respeita o botao Auto; antes ligava o AUTO sem avisar

## 1.4.0

- **NOVO: a tarefa continua sozinha ate terminar** — contexto cheio ou limite de passos nao param mais o trabalho nem pedem clique, em qualquer modo. O agente salva o contexto base, recomeca a partir dele e segue enquanto houver avanco
- **Trabalho travado muda de estrategia** — sem avanco, ele recomeca com o contexto limpo, aciona o apoio do Claude Code ou do Codex quando disponivel e tenta passos menores. So para depois de rodadas seguidas sem avancar, dizendo o que concluiu e o que falta
- **Nao encerra com itens em aberto** — a lista e cobrada ate ser concluida, e "posso continuar?" recebe "sim" sozinho. Perguntas de verdade continuam chegando a voce
- **Resumos mais rapidos no LM Studio** — os resumos do contexto sao pedidos sem raciocinio. O mesmo vale depois de uma resposta vazia, que costuma ser o modelo gastando a janela pensando
- **Espera o modelo voltar** — se o LM Studio cair no meio da tarefa, o agente tenta de novo por cerca de 3 minutos antes de desistir
- **Correcao: aprovacao a toa** — uma edicao que nao se aplica ao arquivo volta para o modelo, sem parar a tarefa para voce aprovar

## 1.3.0

- **Correcao: "A conversa excedeu o limite de tokens"** — com janela pequena, as instrucoes, ferramentas, erros do editor e historico ja quase enchiam o contexto, e so as etapas da tarefa eram resumidas. Agora o pedido e ajustado antes de cada envio: sai primeiro o que ajuda menos, e a sua mensagem nunca e descartada. Se o servidor recusar, o agente le o tamanho real na resposta, ajusta e tenta de novo
- **Correcao: resposta como se voce nao tivesse escrito nada** — o LM Studio pode cortar o meio de um pedido grande demais sem avisar, e a sua mensagem podia ir junto. O ajuste antes do envio evita isso
- **NOVO: contexto reiniciado sem perder a base** — quando resumir nao basta, a conversa recomeca com o pedido, a lista de tarefas, os fatos descobertos e o que ja foi feito, e a tarefa continua
- **NOVO: contexto base no MCP de memoria** — com o servidor `memory` ligado, esse contexto e salvo nele, em um registro por projeto. Em uma conversa nova, "continue de onde parou" recupera o registro
- **O modelo local faz o trabalho; o CLI e so apoio** — o Claude Code ou o Codex so e oferecido em trabalho grande, quando voce pede ou depois de erros repetidos. Se ele falhar ou atingir o limite de uso, o modelo local assume na hora, e o CLI fica 30 minutos fora
- **Janela de contexto sempre atual** — o LM Studio pode recarregar o modelo com outro tamanho depois de uma queda. O Eucode percebe, inclusive no meio da tarefa, e o valor informado nas configuracoes nunca passa do que esta carregado
- **Correcao: queda do motor do LM Studio** ("terminated") agora tambem e tentada de novo
- **Correcao: validacao de pagina estatica** — mudou um `.js` ou `.css`, o agente confere a pagina que o usa, sem deixar um servidor aberto
- **Historico mais limpo** — avisos de erro e chamadas de ferramenta cruas nao voltam mais para o modelo

## 1.2.0

- **NOVO: o agente valida antes de entregar** — depois de alterar codigo, ele roda os testes, a checagem de tipos ou o build do projeto; sem nada disso, executa o que mudou. Se algo falhar, corrige e valida de novo. Se terminar sem validar, a resposta avisa. Da para desligar em Configuracoes > Validar antes de concluir
- **NOVO: confere a tela com um print** — quando a mudanca e de interface, o agente abre a pagina no Chrome ou Edge instalado, sem janela, tira um print, que fica nas etapas da tarefa, e verifica erros de console e de rede, pagina em branco, imagem quebrada e conteudo cortado. Modelos com visao tambem avaliam o print. Se precisar, sobe o servidor do projeto, com a mesma aprovacao dos comandos, e encerra no fim. So abre `localhost` e arquivos do projeto
- **NOVO: todo plano vira checklist** — se o modelo escrever o plano no texto e comecar a trabalhar, as etapas viram a lista fixa embaixo. O agente e lembrado de marcar cada item durante a execucao
- **Correcao: print enviado quebrava na primeira tentativa** — mensagens com imagem iam por um caminho sem ferramentas, e a tentativa do modelo de ler um arquivo aparecia crua no chat (`<|tool_call>call:read_file...`). Agora a imagem segue pelo agente completo, tambem no meio de uma tarefa. Chamadas escritas como texto no formato do Gemma sao reconhecidas, e as cortadas sao refeitas
- **Correcao: falha momentanea do modelo local encerrava a tarefa** — em erro do servidor, como falta de memoria no LM Studio, o agente tenta de novo ate duas vezes, do ponto em que parou
- **Correcao: agente girava sem avancar** — depois de uma edicao que nao casava com o arquivo, o modelo relia e reenviava a mesma lista. Agora o erro ja traz o conteudo atual, e reenviar a lista sem mudanca devolve o proximo passo
- **Correcao: AUTO insistia em build que nao existe** — em projeto sem teste nem build, o agente era cobrado varias vezes. Instalar um pacote com "test" no nome tambem deixou de contar como teste

## 1.1.1

- **Checklist fixo embaixo** — a lista de tarefas fica presa logo acima da caixa de mensagem enquanto o agente trabalha, com a contagem do que ja foi feito. Clicar no titulo recolhe a lista. No fim, ela vai para a conversa, junto da resposta
- **Correcao: erro sem explicacao** — com o LM Studio desligado, o chat mostrava "Erro ao chamar o modelo. Detalhe:" e nada mais. Agora diz que nao conseguiu conectar

## 1.1.0

- **NOVO: reforco do Claude Code ou do Codex** — se um deles estiver instalado, o agente local entrega a ele as partes pesadas da tarefa, ou pede ajuda sozinho quando um comando falha tres vezes seguidas ou ele trava. O andamento aparece na linha de atividade, e o agente local segue com os comandos e a verificacao
  - Usa o login que voce ja fez no proprio programa. O Eucode nao le nem guarda essas credenciais
  - Pergunta antes de usar, porque o codigo necessario sai do computador e conta no uso da sua conta. Em Configuracoes > Reforco por CLI da para usar sem perguntar, escolher qual ou desligar
- **NOVO: assinatura nos commits do agente** — os commits levam "Generated with Eucode IA", com o link da loja, e o coautor. Os PRs criados com `gh pr create` levam a mesma linha. Da para desligar ou listar pastas e repositorios que ficam sem assinatura

## 1.0.0

- **NOVO: mensagem no meio da tarefa** — o que voce escreve enquanto o agente trabalha aparece no lugar certo da conversa, e a atividade continua abaixo dela. O agente considera a mensagem na etapa seguinte, junto com o pedido original. Antes ela podia se perder se o modelo ja estivesse escrevendo a resposta final. O botao de enviar tambem fica ativo durante a tarefa
- **NOVO: checklist e linha de atividade no lugar da timeline** — o chat mostra a lista de tarefas e, embaixo, o que esta sendo feito e ha quanto tempo. Clicar na linha abre todas as etapas, com IN/OUT. Se o agente tentar encerrar com itens em aberto, e lembrado uma vez de concluir ou marcar
- **NOVO: tarefas grandes em modelo com janela pequena** — perto do limite, as etapas antigas viram um resumo; os seus pedidos e a lista de tarefas nunca saem do contexto. A saida completa de cada ferramenta fica guardada durante a tarefa e o agente a consulta de novo com `recall`. Se o servidor recusar por tamanho, o agente compacta e tenta outra vez. Ao final, o que foi descoberto e feito fica na memoria da sessao para a proxima mensagem
  - A janela carregada no LM Studio e no Ollama e detectada sozinha quando o campo esta vazio
  - Limite de etapas por rodada: 50 (era 20), e 80 em AUTO (era 40)
- **NOVO: acesso ao computador inteiro, com permissao** — o agente le, pesquisa e altera arquivos fora do projeto. Na primeira vez em cada pasta ele pergunta: so desta vez, a pasta ou todo o computador, valendo para a conversa. Fora do projeto, toda alteracao mostra o diff, inclusive em AUTO. Arquivos com senhas ou chaves (`.ssh`, `.env`, `.pem`...) pedem sempre, um a um
- **Busca refeita** — acha tambem nomes de arquivos e pastas, ignora maiusculas e acentos, cobre todas as pastas abertas e nao depende de ripgrep, grep ou `sh`, que faltam no Windows. Para em 20 segundos e avisa se o resultado for parcial
- **Correcao: agente refazia a tarefa depois de concluir** — frases como "corrigi o bug" eram tratadas como promessa nao cumprida mesmo apos a edicao real. Agora so contam quando nenhuma ferramenta alterou algo
- **Correcao: git no Windows** — `run_git` dependia de `sh`; agora roda direto, sem shell
- **Visual novo, com as cores do tema do VS Code** — o chat acompanha o tema ativo (claro, escuro ou alto contraste), inclusive no realce de codigo. Respostas sem caixa, ferramentas em cartoes IN/OUT, cabecalho so com icones e o titulo da conversa, e uma unica caixa de mensagem com anexo, comandos, modo, modelo, tokens e arquivos de contexto. Configuracoes e MCP abrem em tela cheia no painel
- **NOVO: skills do Claude, GPT (Codex) e Gemini, e as suas proprias** — o Eucode encontra as skills (`SKILL.md`) globais e do projeto que esses agentes ja usam, sem copiar nada. O agente escolhe pela descricao, ou voce chama com `/nome-da-skill`. Icone de livro no topo do chat: lista, filtro, abrir o arquivo e criar. Tambem da para pedir no chat ("crie uma skill para..."), e o agente so salva depois da sua aprovacao, inclusive em AUTO. As suas ficam em `~/.eucode/skills` ou `.eucode/skills`
  - **Contexto de modelo local**: vai um catalogo curto, com as mais parecidas com o pedido primeiro; as instrucoes so entram quando a skill e usada, em partes se forem longas
  - Skill nao libera permissao: comandos e escritas seguem pedindo aprovacao, e `allowed-tools` e ignorado. Em pasta nao confiavel, as skills do projeto nao sao lidas
- **NOVO: tela de servidores MCP e Loja** — cadastre servidores locais, HTTP ou colando JSON, ligue, desligue e remova sem editar arquivo. A Loja traz servidores conhecidos prontos para adicionar e busca no registro oficial do MCP. Chaves e tokens vao para o cofre do VS Code, nao para o `mcp.json`
- **NOVO: cliente MCP (Model Context Protocol)** — o agente agora usa ferramentas de servidores MCP externos, locais (stdio, ex: `npx`) ou por Streamable HTTP. A configuracao fica em `~/.eucode/mcp.json` (global) ou `.eucode/mcp.json` (projeto), no formato `mcpServers` que outros clientes ja usam, e editar o arquivo vale na mensagem seguinte. Dois comandos novos na Command Palette: **Servidores MCP** e **Abrir mcp.json**. Implementado sem dependencias novas em runtime
  - **Aprovacao**: cada ferramenta MCP pede confirmacao antes de rodar, inclusive em modo AUTO — nao da para saber de fora se ela so le ou se tem efeito externo. "Permitir na sessao" vale para aquela ferramenta, e `autoApprove` no `mcp.json` dispensa a pergunta
  - **Projeto clonado nao executa nada sozinho**: servidor definido no workspace so inicia depois de voce ver a definicao e permitir. Se a definicao mudar, pergunta de novo
  - **Contexto de modelo local**: os schemas ocupam ate ~25% da janela configurada. Passando disso, vao so as ferramentas mais parecidas com o pedido, com aviso nas etapas. `tools` no `mcp.json` limita manualmente
  - Limitacoes: sem login OAuth (use token em `headers`), sem o transporte SSE antigo, e so ferramentas (sem resources/prompts). Nao disponivel no modo CHAT

## 0.22.0

- **NOVO: `web_search` sempre disponivel (liberdade de acesso a internet)** — antes, `web_search` (alem de `run_git`) so aparecia pro modelo quando o prompt batia com uma lista fixa de palavras-chave (uma otimizacao pra reduzir o espaco de decisao de modelos pequenos). A lista nao cobria pedidos obvios como "GitHub" ou "subir o projeto", entao a ferramenta certa ficava invisivel justamente quando mais fazia falta. `web_search` agora e oferecido em toda rodada de DEV, sem depender de palavra-chave (continua respeitando o toggle de ativar/desativar nas ferramentas)
- **Correcao: modelo alucinava ter feito push pro GitHub quando a ferramenta de git nem estava disponivel** — reproduzido: o usuario pediu pra subir o projeto pro GitHub, o modelo afirmou ter feito o push (sem nenhuma chamada real a `run_git`, que estava oculto pela mesma lista de palavras-chave — "GitHub"/"subir"/"repositorio" nao batiam com ela), e quando questionado sobre qual conta/link, negou ter qualquer capacidade de subir codigo. A lista de palavras-chave que libera `run_git` agora inclui github/gitlab/bitbucket e verbos de upload (subir/enviar/publicar + projeto/codigo/repositorio). Alem disso, dois detectores foram ampliados: `detectsPendingAction` agora reconhece alegacoes de sucesso falso em push/upload ("subi o projeto", "fiz o push") sem tool call correspondente, e `detectsCapabilityDenial` agora reconhece negacao de capacidade de subir/publicar/enviar (antes so cobria "executar/acessar/rodar")

## 0.21.0

- **Correcao: token especial do modelo (`<|im_end|>`) vazando no preambulo da timeline** — reproduzido em modo AUTO: o texto que o modelo escreve antes de chamar uma ferramenta e "congelado" no webview a partir do stream bruto (sentinel `\x00CLEAR`), e esse ponto especifico nunca passava pela limpeza de special tokens (`stripSpecialTokens`) que ja existia pro texto FINAL da resposta desde a 0.16.4 — so esse caminho intermediario ficou de fora. Agora o webview tem a mesma limpeza aplicada em todo lugar que pode exibir texto bruto do modelo
- **NOVO: deteccao de resposta repetida (modelo travado no mesmo erro)** — reproduzido em AUTO com um build falhando: o modelo respondeu a mesma frase ("corrija o erro e tente novamente") identica em toda tentativa, ate esgotar as 15 tentativas do teto de auto-continuacao sem nunca tentar algo diferente. Novo guard `checkRepeatedText` (`execution-guard.ts`) detecta 3 respostas identicas seguidas e injeta uma correcao mais forte (pedindo causa raiz especifica ou admitir que travou) — ainda com tentativas sobrando, em vez de descobrir so no fim que nunca ia sair do lugar. Vale em qualquer modo, nao so AUTO
- **Card do Bash unificado com o das demais ferramentas (IN/OUT, estilo Claude Code)** — o terminal ao vivo do `run_command` usava um componente proprio (so comando + saida crua); agora usa o mesmo card colapsavel com secoes **IN** (comando) e **OUT** (saida, atualizada em tempo real) que as demais ferramentas ja tinham desde a 0.19.0. Diferente das outras (que so sabem o resultado no final e comecam colapsadas), o card do Bash comeca **expandido** — o mais comum e querer acompanhar a saida ao vivo — e permanece expandido ao terminar, para revisar a saida completa sem precisar clicar

## 0.20.0

- **NOVO: menos confirmacao manual, sem abrir mao de seguranca** — duas mudancas, ambas fora do modo AUTO:
  - `run_command` deixa de pedir aprovacao para comandos classificados como **seguros** pelo classificador de risco ja existente (ex: `ls`, `cat`, `npm test`, `node --version`) — o mesmo criterio que ja isentava subcomandos git read-only (`git status`, `git log`, etc.) agora vale tambem para comandos de terminal em geral. Comandos **perigosos** (ex: `npm publish`, `git reset --hard`) continuam pedindo confirmacao normalmente; nada no bloqueio automatico de comandos destrutivos mudou.
  - Escrever/editar um arquivo pede confirmacao uma vez; aprovado, o mesmo arquivo nao pede de novo pelo resto da tarefa (nem em mensagens seguintes da mesma sessao — persiste em `.eucode/memory/`, igual ja acontecia com comandos aprovados). Antes, cada write/edit no mesmo arquivo reabria o dialogo de aprovacao, mesmo already tendo sido aprovado minutos antes.
  - Validado com um harness deterministico (servidor HTTP local simulando respostas do modelo, sem depender de um LLM real cooperar): comando seguro nao aciona confirmacao, comando perigoso aciona, e o segundo write no mesmo arquivo nao reabre o dialogo

## 0.19.0

- **NOVO: card colapsavel IN/OUT para toda ferramenta, no estilo do Claude Code** — antes, so `run_command` tinha um bloco de terminal ao vivo; as demais ferramentas (ler/escrever arquivo, listar diretorio, buscar, git, etc.) so mostravam uma linha de status ("Reading file: X"), sem detalhe do argumento usado nem da saida real. Agora toda execucao de ferramenta (exceto `run_command`, que mantem seu terminal ao vivo) ganha um card colapsavel na timeline com secoes **IN** (argumentos) e **OUT** (resultado, com erro destacado). O agente (`loop.ts`) passa a emitir nome+argumentos+saida de cada chamada de ferramenta pelo novo callback `onToolResult`, e o webview renderiza o card anexado ao passo correspondente
- **Tema visual redesenhado: paleta neutra, sem acentos neon** — a interface trocou o fundo azul-marinho escuro com acentos neon (azul `#3a7bd5`, verde `#22c55e`, ciano `#00d4ff`) por uma paleta neutra em cinza escuro, no espirito do Claude Code — cor reservada para poucos sinais funcionais (sucesso, erro, modo ativo), sem saturacao "cyberpunk". Cores de syntax highlighting dentro de blocos de codigo renderizados nao foram alteradas (permanecem como em qualquer tema escuro de editor). Validado visualmente via Playwright headless carregando o webview real e simulando a timeline completa (status, cards de ferramenta, modos AUTO/HYBRID, painel de configuracoes) antes e depois da mudanca

## 0.18.3

- **Correcao: modelo local negava ter acesso a ferramentas ("como sou uma IA, nao tenho acesso ao terminal do seu computador")** — reproduzido com Qwen2.5-Coder-7B via Apple MLX. Testado isoladamente contra o `mlx_lm.server` real: com contexto limpo o modelo reconhece as ferramentas corretamente ("Sim, tenho acesso a todas as ferramentas do plugin"); a negacao so aparece depois de uma rodada anterior confusa na mesma conversa — e, uma vez dita, se autorreforca: como a resposta e salva no historico e reinjetada como contexto, o modelo passa a imitar a propria negacao em toda pergunta seguinte, mesmo quando o usuario insiste que ele tem acesso (mesma classe de bug do `[CONTINUE_BUTTON]` da 0.18.0, com conteudo diferente). Novo guard `checkCapabilityDenial` (`execution-guard.ts`) detecta essa negacao — em qualquer modo, nao so AUTO — e injeta uma correcao lembrando o modelo do schema de ferramentas real da mensagem. Verificado de ponta a ponta contra o `mlx_lm.server` real: apos o nudge, o modelo chama `list_directory` corretamente na proxima resposta

## 0.18.2

- **Correcao: modelo descrevia a acao em vez de executa-la e o agente aceitava como resposta final** — em modo AUTO, o mecanismo que detecta "modelo narrou em vez de agir" (`vou fazer X`) so cobria narracao em 1a pessoa. Reproduzido com uma resposta real: apos chamar uma ferramenta de observacao no 1o passo, o modelo caiu em modo instrucional na rodada seguinte — "Chame `run_command` para instalar as dependencias." — em vez de chamar a ferramenta de fato. Como (1) o guard `modelIsPlanning` so olha se ALGUMA ferramenta ja rodou na rodada inteira (nao no passo atual) e (2) a frase e imperativa, nao "vou X", nenhum dos dois detectores disparou, e o agente devolveu a narracao como se a tarefa estivesse concluida. Adicionados padroes para o modo imperativo/instrucional ("chame", "execute a ferramenta", "rode o comando", "call the tool") e para "vou comecar", que tambem faltava. A logica de deteccao foi extraida para `src/agent/pending-action.ts`, isolada de dependencias do VS Code, para poder ser testada diretamente

## 0.18.1

- **Correcao critica: `run_command` nao achava `node`/`npx`/`npm` mesmo instalados** — quando o VS Code e aberto pelo Finder/Dock/Spotlight (nao a partir de um terminal), o processo herda o PATH minimo do sistema operacional (`/usr/bin:/bin:/usr/sbin:/sbin`). Homebrew, nvm, pyenv etc so entram no PATH via `.zshrc`/`.zprofile`, que um app GUI nunca sourceia — entao o extension host via `spawn` sem ajuste de `env` simplesmente nao encontrava esses binarios, mesmo funcionando perfeitamente num terminal normal. Reproduzido com `npx create-next-app@latest`: "npx was not found" apesar do Node instalado. Agora o plugin resolve o PATH real do usuario uma vez por sessao (rodando o shell de login do usuario, a mesma tecnica que o terminal integrado do proprio VS Code usa) e usa esse PATH — mais um fallback fixo com os diretorios mais comuns do Homebrew — em toda execucao de comando: `run_command` (ferramenta principal do agente), `runCommand`/`runGit` (usados por outras ferramentas) e a deteccao de instalacao global do Playwright. Verificado com um PATH minimo simulado: `npx --version` e `npm root -g` passaram a resolver corretamente

## 0.18.0

- **NOVO: indexacao real do RAG via Qdrant** — o backend Qdrant (BETA desde 0.15.0) so sabia *consultar* o vetorial; nao existia nenhum caminho no codigo para *popular* uma collection, entao qualquer teste dependia de indexar na mao por fora do plugin. Agora o comando **"Eucode IA: Indexar Workspace para RAG (Qdrant)"** (Command Palette) varre o workspace, faz chunking, gera embeddings no host configurado (`ragEmbedHost`/`ragEmbedModel` — qualquer servidor `/v1/embeddings` compativel com OpenAI: LM Studio, Ollama, ou um shim sobre MLX) e faz upsert no Qdrant, criando a collection automaticamente com a dimensao certa. Verificado de ponta a ponta contra um Qdrant e um servidor de embeddings locais reais: indexar → consultar → contexto formatado, tudo com dados de verdade
- **NOVO: indexacao incremental (evita contexto stale no RAG)** — indexar uma vez so não bastava: depois de editar um arquivo ja indexado, o Qdrant continuava servindo o conteudo ANTIGO como contexto, o que e uma fonte direta de alucinacao (o modelo "lembra" de codigo que nao existe mais). Agora, com RAG habilitado + backend Qdrant, o plugin reindexa automaticamente um arquivo ao salvar (`onDidSaveTextDocument`) e remove os pontos de um arquivo deletado/renomeado (`onDidDeleteFiles`/`onDidRenameFiles`) — silencioso, sem notificacoes a cada save, so uma mensagem transiente na status bar quando algo muda de fato. Cada reindex de arquivo primeiro apaga os pontos antigos daquele path antes de inserir os novos, entao um arquivo que encolheu nunca deixa "sobras" de chunks da versao mais longa anterior. Verificado: editar um arquivo indexado e re-consultar o RAG nao retorna mais o texto da versao antiga
- **Correcao: embedding degenerado (NaN) derrubava a indexacao inteira** — descoberta ao indexar este proprio repositorio: um chunk quase todo feito de regex/pontuacao fez o modelo de embedding local devolver um vetor com `NaN`, e como isso nao e JSON valido, a chamada falhava com excecao nao tratada e abortava o restante da indexacao (arquivos inteiros ficavam de fora so por causa de 1 chunk ruim). Agora todo vetor e validado (finito, sem NaN/Infinity) antes de ser usado; um chunk invalido e contado e pulado, o resto do arquivo e do workspace continua normalmente
- **Correcao critica (Apple MLX): o plugin podia mandar o modelo errado pro servidor** — o `mlx_lm.server` responde `/v1/models` escaneando **todo o cache do Hugging Face** do usuario (nao so o modelo carregado via `--model`); qualquer outro modelo mlx no mesmo cache (ex: um modelo de embedding baixado para RAG) podia aparecer ANTES do modelo em uso. O plugin confiava cegamente no "primeiro" da lista, entao digitar o id certo no campo Modelo nao garantia nada — o servidor recebia outro id e respondia 404 ("Model type X not supported"). Agora (`resolveModelId`) um id digitado explicitamente nunca e substituido: so e usado para completar um prefixo `org/` que falte, e so cai para "o primeiro da lista" quando o campo Modelo esta vazio
- **Correcao: clique acidental no botao Stop cancelava a tarefa sem o usuario perceber** — o botao Stop tinha `display:none` e so entrava no layout (empurrando o botao Enviar/Injetar) no exato instante em que o agente comecava a rodar — o momento mais provavel do usuario clicar ali de novo. Um clique destinado ao Enviar podia cair em cima do Stop recem-aparecido, cancelando a execucao sem nenhuma acao consciente. Trocado para `visibility:hidden`: o botao reserva o espaco o tempo todo, entao o layout nunca pula
- **Correcao critica: sentinel de UI vazando pro modelo causava loop infinito de repeticao** — `[CONTINUE_BUTTON]` e um marcador interno (o webview o usa so pra desenhar o botao "Continuar" e sempre o esconde do usuario) sem nenhum significado conversacional, mas o texto CRU da resposta — sentinel incluso — era salvo no historico da sessao. Como o historico e reinjetado como contexto nas proximas rodadas, o modelo passava a ver seu proprio turno anterior terminando em `[CONTINUE_BUTTON]` e, principalmente em modelos locais pequenos, comecava a imitar esse padrao: repetia a mesma frase + `[CONTINUE_BUTTON]` dezenas de vezes ate estourar o limite de passos. Agora o sentinel e removido antes de qualquer coisa ir para o historico (`extension.ts`), e removido de novo na leitura (`buildMessagesFromHistory`/`buildHistorySummary`) para saneiar sessoes que ja tinham historico contaminado salvo em disco — nao precisa limpar nada manualmente

## 0.17.0

- **NOVA FERRAMENTA: controle de navegador (browser_action)** — o agente agora pode abrir um navegador real (Chrome/chromium ou Safari/webkit), navegar em URLs, capturar erros de console e de rede, clicar em elementos, preencher formularios, tirar screenshots, executar JavaScript na pagina e ate gerar testes. Ideal para testar aplicacoes web de ponta a ponta. A ferramenta so aparece quando a tarefa menciona navegador/teste web (para nao poluir tarefas comuns). Depende do [Playwright](https://playwright.dev), que **nao vai empacotado** no plugin (pesa centenas de MB): na primeira vez que voce usar, o agente avisa como instalar (`npx playwright install`). Traz o trabalho do PR #6
- **Seguranca: classificacao de risco de comandos** — antes de rodar um comando, o Eucode agora o classifica (seguro / perigoso / bloqueado). Comandos que podem causar dano irreversivel sao bloqueados; comandos perigosos pedem confirmacao mesmo no modo AUTO. Complementa a blocklist existente
- **Busca mais portavel** — `search_in_workspace` ganhou um fallback em JavaScript puro que funciona sem ripgrep nem shell Unix (util no Windows ou em ambientes minimos), alem do caminho rapido com ripgrep/grep quando disponiveis

Esta versao tambem consolida em uma so release todo o trabalho recente das series 0.14–0.16 (suporte a Apple MLX, orquestracao para modelos pequenos, leitura de arquivos Office, correcoes de tool-calling e de timeout). Veja as entradas abaixo para o detalhe de cada item.

## 0.16.6

- **Correcao critica: "Falha ao chamar o LLM" / agente travando com modelos locais lentos** — o stream tinha um timeout de socket curto (5s, default do Node). Em maquinas mais lentas (ex: MacBook Air), um modelo local leva 15-30s so processando um prompt grande ANTES de gerar o primeiro token — e a conexao morria nesse intervalo, gerando falhas intermitentes onde o agente "nao saia do lugar" e dava poucos passos. Agora o stream usa um timeout de INATIVIDADE de 2 minutos, re-armado a cada byte recebido (inclusive os keepalives que o servidor MLX envia durante o processamento). So dispara se o servidor ficar realmente mudo. Verificado com prompt grande levando 29s: antes falhava, agora completa
- **Mais casos de "descreveu mas nao executou" detectados** — o mecanismo que empurra o modelo a agir (em vez de so narrar "vou fazer X") agora reconhece tambem "vou procurar", "vou buscar", "vou ler", "vou analisar", "vou listar", "vou abrir" — verbos que o modelo usava para narrar sem chamar a ferramenta

## 0.16.5

- **NOVO: leitura de arquivos Office e diagramas (.xlsx, .docx, .pptx, .drawio)** — antes, pedir para o agente ler um desses arquivos despejava o binario cru (um .xlsx e um ZIP) como texto, enchendo o contexto de lixo — e no Apple MLX isso estourava a memoria da GPU e **derrubava o servidor** (Metal Insufficient Memory). Agora o Eucode extrai o **texto real**: celulas por aba (xlsx), paragrafos (docx), texto dos slides (pptx) e rotulos das formas (drawio). Se o conteudo for maior que a janela de contexto configurada, entrega o inicio + um resumo estrutural, sem nunca estourar a memoria. Feito com o `zlib` nativo do Node — **nenhuma dependencia nova**, o tamanho do plugin nao muda

## 0.16.4

- **UI mais limpa com Apple MLX** — dois ruidos que apareciam na conversa foram removidos: (1) o JSON da chamada de ferramenta (`{"name": "...", "arguments": ...}`) nao aparece mais na timeline quando a ferramenta e executada — antes ele era congelado na tela; agora, quando o texto ERA a propria chamada, a bolha e descartada por completo. (2) Special tokens do modelo (`<|im_start|>`, `<|im_end|>`, `<|endoftext|>` e afins) que o `mlx_lm.server` nao filtrava e vazavam como se fossem uma resposta agora sao removidos da saida. Ambos os ajustes sao cosmeticos — nao mudam o que o agente executa

## 0.16.3

- **Correcao critica (Apple MLX): o agente nao executava as ferramentas** — o `mlx_lm.server` nao faz o parsing de tool-calling nativo: ele deixa o campo `tool_calls` vazio e devolve a intencao do modelo como TEXTO (o Qwen ainda envelopa em ` ```xml <tools>{...}</tools> ``` `). O Eucode exibia esse JSON cru na tela e nada era executado. Agora o parser de recuperacao reconhece esses formatos — o objeto plano `{"name": ..., "arguments": ...}` e os envelopes `xml`/`<tools>`/`<tool_call>` — converte em execucao real da ferramenta e limpa a bolha da UI para nao mostrar o JSON. Verificado de ponta a ponta contra um `mlx_lm.server` real

## 0.16.2

- **NOVO: janela de contexto configuravel, com default por provedor** — o Eucode agora tem um campo **Janela de contexto (tokens)** nas configuracoes. Antes a calibragem de contexto (quando podar o historico, quanto de cada output de ferramenta manter) era fixa em ~2048 tokens — bom para LM Studio com modelo pequeno, mas desperdicava a janela em servidores modernos. Agora voce ajusta manualmente, e ao trocar de provedor o campo ja sugere um default coerente: **LM Studio 2048, Ollama 4096, Apple MLX 8192, Anthropic 32768**. Toda a calibragem deriva desse valor: a poda so dispara perto de 60% da janela, o numero de leituras/acoes que o modelo retem escala com o tamanho, e os limites de output crescem junto. Deixe vazio para usar o default do provedor
- **Correcao: 404 ao chamar modelo via Apple MLX** — o `mlx_lm.server` conhece o modelo pelo id completo (ex: `mlx-community/Qwen2.5-Coder-14B-Instruct-4bit`). Se voce digitasse o nome sem o prefixo `org/` (ou deixasse errado), a conexao aparecia OK mas a primeira mensagem falhava com 404. Agora, para MLX, o Eucode consulta `/v1/models` e usa o id real do servidor automaticamente — o campo Modelo virou opcional de verdade

## 0.16.1

- **NOVO: suporte a Apple MLX como provedor** — alem de LM Studio, Ollama e Anthropic, o Eucode agora conversa direto com o [`mlx_lm.server`](https://github.com/ml-explore/mlx-lm), o runtime de inferencia da Apple otimizado para Apple Silicon (M1/M2/M3/M4/M5). Selecione **Apple MLX** no dropdown de provedor: o host default `http://localhost:8080` ja vem preenchido e a ajuda mostra o comando para subir o servidor. Como o `mlx_lm.server` e compativel com a API da OpenAI, todo o resto (ferramentas, streaming, telemetria) funciona sem mudanca. Suba o servidor com:
  ```
  pip install mlx-lm
  python3 -m mlx_lm server --model mlx-community/Qwen2.5-Coder-14B-Instruct-4bit --port 8080
  ```
- **Orquestracao para modelos pequenos: "observar antes de planejar"** — antes o agente era forcado a montar um plano (`todo_update`) ANTES de olhar o projeto, o que fazia o modelo pequeno alucinar o plano inteiro (listava passos sobre arquivos que nem existiam). Agora o 1o passo e sempre uma acao concreta de observacao: le o arquivo citado no pedido, ou lista a raiz do projeto. O raciocinio passa a ser fundamentado no que existe de verdade, nao em suposicao
- **Orquestracao: "fact sheet" que sobrevive a poda de contexto** — na janela apertada dos modelos locais, ler poucos arquivos ja enche o contexto e a poda descarta as leituras antigas — o modelo entao esquecia o que tinha lido e re-lia o mesmo arquivo ate esgotar os passos (sintoma real: tarefa trivial de ler 2 arquivos + criar README nao concluia). Agora um bloco compacto de **fatos destilados** (arquivos lidos + seus simbolos, arquivos escritos, ultimo erro) e reinjetado a cada passo. Mesmo que a leitura bruta seja descartada, o fato permanece — o modelo nao re-le. 100% deterministico, sem chamada extra de IA
- **Correcao: erro do modelo no meio do stream nao e mais confundido com "contexto cheio"** — quando o servidor local (LM Studio/MLX) abre o stream com status 200 e o engine falha no meio (ex: `Compute error` por falta de memoria), o Eucode agora detecta esse erro e mostra uma mensagem acionavel (recarregar o modelo, usar um quant menor, reduzir contexto), em vez do antigo checkpoint enganoso de "a tarefa e longa e o contexto encheu"
- **Seguranca: blocklist de comandos endurecida** — normaliza o comando antes de checar (pega evasoes triviais como `rm -r -f`), amplia os padroes destrutivos (dd, `sudo`/`doas`, substituicao de comando `$(...)`) e deixa explicito que isto e defesa em profundidade, nao sandbox — o gate real e a confirmacao do usuario
- **Seguranca: aviso ao ativar o modo AUTO** — na primeira vez que voce liga o AUTO numa sessao, o chat mostra uma nota explicando que o agente vai editar arquivos e rodar comandos sem pedir aprovacao
- **Modo de voz (JARVIS) pausado temporariamente** — o modo de voz exigia que voce instalasse o `ffmpeg` e subisse um servidor Whisper manualmente, o que contraria a proposta do plugin de funcionar sem setup. Pausamos a feature nesta versao enquanto a reformulamos para funcionar de forma nativa, sem instalacoes. O codigo continua no projeto; a interface de voz apenas fica oculta por enquanto

## 0.15.1

- **NOVO (BETA): suporte a Qdrant no RAG** — alem do Chroma, o contexto vetorial agora aceita [Qdrant](https://qdrant.tech) como backend. Como o Qdrant self-hosted nao embeda texto, o plugin gera o embedding da pergunta via endpoint OpenAI-compativel `/v1/embeddings` (por padrao o mesmo host do LM Studio) antes de consultar. Seletor de backend Chroma/Qdrant nas configuracoes, com campos dedicados de host + modelo de embedding
- **Config de RAG mais clara** — cada campo agora tem label visivel (Endpoint, Collection, Host de embeddings, Modelo de embedding); antes eram inputs sem rotulo, faceis de confundir. Placeholder e ajuda mudam conforme o backend escolhido

## 0.15.0

- **Modo AUTO se auto-continua sozinho** — quando o agente trava por parada branda (contexto do modelo enche ou atinge o limite de passos), em AUTO ele agora retoma sozinho do checkpoint, sem voce precisar clicar "Continuar". Faz isso ate 3 vezes; so depois mostra o botao para clique manual. STOP corta na hora. O `[AUTO PAUSADO]` real (apos 15 tentativas + recovery HYBRID) continua pedindo clique, pois indica que o modelo nao da conta
- **Economia de tokens: nova camada `ContextSanitizer`** — todo output de ferramenta (run_command, git, read, search...) passa por uma limpeza unica antes de ir ao modelo: remove ruido (codigos ANSI, barras de progresso, spinners, linhas repetidas), aplica limpeza por ferramenta (run_command prioriza erros + fim do output, git diff descarta contexto inalterado, search deduplica) e, quando ainda for grande, trunca de forma inteligente preservando inicio + fim (antes cortava cego no meio, descartando o erro). Adaptativo por modo: leve no manual, agressivo no AUTO
- **Regras de negocio otimizadas para modelos pequenos (9-13B)** — system prompt enxugado (~40 regras → principios essenciais, sem duplicar o que ja vai no schema das ferramentas); nudges corretivos unificados em uma fonte unica (`ExecutionGuardService`), traduzidos para portugues, curtos e com tom de "proximo passo" em vez de punitivo
- **Contexto pesado sob demanda** — ProjectIntel e RAG so sao injetados na 1a rodada da sessao ou quando o pedido sugere navegar/buscar codigo, liberando ~700 tokens nas rodadas de continuacao
- **Ancora de plano local** — em tarefas multi-passo sem HYBRID, o agente comeca pedindo um `todo_update` curto, criando um scratchpad que guia melhor o modelo pequeno
- **Ferramentas por fase** — `run_git` e `web_search` ficam ocultas ate a tarefa pedir, reduzindo o espaco de decisao do modelo

## 0.14.3

- **Tarefas longas: checkpoint na memoria em vez de zerar** — quando o agente atinge o limite de passos ou o contexto do modelo enche (respostas vazias), em vez de desistir com "nao foi possivel concluir", ele salva um resumo do progresso na memoria da sessao (passo atingido, arquivos analisados/editados, ultimo erro, pedido original) e oferece um botao para continuar. Ao continuar, esse checkpoint e injetado no contexto (via memoria da sessao), retomando de onde parou sem refazer o que ja foi feito

## 0.14.2

- **Fix: aprovacao por voz nao fechava o card** — ao responder "sim"/"nao" por voz, o agente recebia a decisao mas o card de confirmacao continuava na tela (so o clique manual o removia). Agora o card e fechado quando a voz decide (casado pelo id)
- **Fix: cards de aprovacao concorrentes** — duas aprovacoes seguidas faziam dois ffmpeg competirem pelo microfone. Agora a captura de sim/nao e serializada: responde um card de cada vez, reabrindo o "ouvindo" para o proximo

## 0.14.1

- **TTS fala tambem os preambulos** — frases que o modelo escreve antes de chamar uma ferramenta (ex.: "Vou analisar a estrutura do projeto e gerar um resumo conciso.") aparecem na timeline mas nao passavam pelo agent_response, entao nao eram faladas. Agora sao faladas no momento em que o texto e congelado (antes da tool call), enfileiradas sem cortar a fala em curso e sem repetir o mesmo preambulo

## 0.14.0

- **TTS de respostas longas: fala em pedacos** — respostas grandes (comuns no modo AUTO) eram truncadas em 1500 caracteres e o speechSynthesis travava com texto gigante, fazendo o JARVIS nao falar. Agora a resposta e quebrada em pedacos por frase (~240 chars) e falada audio por audio, sequencialmente, sem truncar. Tabelas markdown e linhas decorativas sao filtradas da fala
- **Borda verde tambem durante a fala** — o painel pulsa em verde enquanto o JARVIS le a resposta, nao so quando ouve
- **Perguntas de aprovacao faladas + escuta automatica** — quando o agente pede aprovacao (editar arquivo / rodar comando) e a wake word esta ativa, o JARVIS fala a pergunta ("Posso editar X? Diga sim ou não.") e abre o microfone para sua resposta apos a pergunta terminar (evitando captar a propria voz)

## 0.13.3

- **Wake word: mais variacoes de pronuncia aceitas** — "eu cold", "eu coge", "eu coach", "eu coja", "eu coque" (alem das anteriores). A terminacao do regex foi ampliada (g/ge/j/ja/je/jo/ch/che/sh/que/k). Continua rejeitando falsos positivos como "eu quero", "o coach foi fã" e "eu cuido da casa"

## 0.13.2

- **Borda de escuta estilo Apple Intelligence** — quando o Eucode reconhece a wake word e vai gravar seu comando (ou ouve sua resposta de aprovacao), uma borda verde pulsa suavemente em volta de todo o painel. Apaga ao voltar para a escuta passiva
- **Confirmacao falada "Estou ouvindo"** — ao detectar "Eucode", o JARVIS responde em voz alta "Estou ouvindo" antes de gravar. O host aguarda ~1.7s (a fala terminar) antes de iniciar a captura, evitando que o microfone grave a propria voz

## 0.13.1

- **Deteccao da wake word ainda mais tolerante** — inclui variacoes com "u" que o Whisper produz ("eu cuide", "eu cuíde", "eu cude"). Continua rejeitando falsos positivos como "eu quero" e "eu cuido da casa" (so dispara quando a 2a parte termina em d/t, como em "cuide")

## 0.13.0

- **Aprovacao por voz** — quando o modo de escuta ("Eucode") esta ativo e o agente pede aprovacao (editar arquivo ou rodar comando), o JARVIS grava a sua resposta e identifica "sim"/"nao" (PT-BR + EN), aprovando ou recusando sem clique. Se a resposta for ambigua, re-escuta ate 3 vezes; se continuar incerta, o card fica para decisao manual. Resposta afirmativa em comando aprova so aquela vez ('once'). Banner visual indica "Diga sim ou nao". Clique manual no card sempre tem prioridade

## 0.12.1

- **Deteccao da wake word "Eucode" mais tolerante** — o Whisper transcreve a palavra de varias formas ("eu coude", "eu code", "eu, colde", "you code"…). A deteccao agora usa um regex que aceita "eu/you/é/ei/hey" + algo parecido com "code", tolerando pontuacao, e rejeita falsos positivos como "eu quero". O mesmo se aplica a remocao da wake word do inicio do comando

## 0.12.0

- **Modo de escuta por palavra de ativacao ("Eucode")** — opcional, ligado por switch na config do JARVIS. O host ouve o microfone continuamente em janelas curtas (~3s), transcreve via Whisper e procura a palavra de ativacao. Ao detectar, grava o comando e **para automaticamente apos ~5s de pausa** (via `silencedetect` do ffmpeg, sem lib nova), transcreve e envia direto ao agente. Indicador de estado na config (ouvindo / gravando / transcrevendo). Palavra configuravel. Consome CPU/bateria enquanto ativo

## 0.11.2

- **Pronuncia de termos tecnicos em ingles na fala (TTS)** — a voz PT-BR lia palavras como "deploy", "commit", "build", "file" com pronuncia portuguesa errada. Agora um dicionario aportuguesa a grafia so na fala (deploy→déploi, commit→câmit, build→bíld, file→fáiou, release→rilíss, etc.). Aplicado apenas quando a voz e PT-BR; o texto exibido no chat nao muda

## 0.11.1

- **TTS fala apenas a resposta final do LLM** — a narracao passo-a-passo da timeline (Analisando, Lendo arquivo, etc.) foi removida. Agora o JARVIS le em voz alta somente o texto que o modelo retorna (blocos de codigo continuam omitidos pelo `cleanForSpeech`)

## 0.11.0

JARVIS funcional de ponta a ponta + correcao critica de API key.

- **Captura de microfone via ffmpeg (fora do webview)** — o webview do VSCode bloqueia `getUserMedia` (Electron nega midia ao iframe: `NotAllowedError` sem prompt do macOS, mesmo apos reset do TCC). A gravacao agora roda no processo da extensao via `ffmpeg -f avfoundation` (novo `src/services/audio-capture.ts`), grava wav 16kHz mono e encaminha ao Whisper. Requer `brew install ffmpeg`
- **Selecao de microfone na config do JARVIS** — dropdown com os dispositivos de audio do sistema (via `ffmpeg -list_devices`), com botao de atualizar. Nao usa mais device fixo no codigo
- **Auto-envio por voz** — ao parar a gravacao, o texto transcrito e enviado direto ao agente, sem passar pelo campo de input
- **Narracao da timeline (TTS)** — cada passo (Analisando, Lendo arquivo, etc.) e falado em voz alta, com fila e texto humanizado em PT-BR
- **Voz configuravel e mais masculina/moderna** — dropdown de voz na config com botao de teste; por padrao escolhe uma voz masculina do idioma (prioriza "Felipe" em PT-BR) com tom levemente mais grave. TTS agora tambem fala respostas de provedores com streaming (usava `msg.text` que vinha vazio nesses casos)
- **Correcao critica: API key principal era apagada ao salvar** — `save_config` usava `apiKey: message.apiKey ?? ''`; como o webview envia o campo vazio quando o usuario nao redigita, a chave salva era apagada a cada save. Agora campo vazio significa "manter a chave salva" (mesma protecao que o Hybrid ja tinha)
- **Pontinhos persistentes nos campos de chave** — API Key e chave do Hybrid mostram `••••••` quando ha chave salva, confirmando visualmente que continua guardada (o value segue vazio por seguranca)
- **Fix: `load_config` nao enviava `jarvisEnabled`** ao webview — o botao de microfone so aparecia depois de reabrir e salvar as configuracoes

## 0.10.2

- **JARVIS marcado como BETA** explicitamente — selo no painel de configuracoes (`🎙 JARVIS — Modo de voz BETA`), tooltip do botao de microfone e secao do README com aviso. Feature funciona mas integracoes ainda em estabilizacao
- **README com guia completo do whisper-server standalone para Apple Silicon** — alternativa recomendada enquanto o LM Studio 0.4.x tem bug no carregamento de modelos ASR. Setup em 4 comandos via `brew install whisper-cpp`, lista de modelos disponiveis (tiny/base/small/medium/large-v3) com tamanho e qualidade, configuracao do plugin (`http://localhost:1235`), e exemplo de LaunchAgent para auto-iniciar no boot do Mac

## 0.10.1

Compatibilidade com servidores Whisper alternativos.

- `transcribeViaWhisper` no extension.ts e o handler `/transcribe` do voice-server agora tentam **2 paths em sequencia**:
  1. `/v1/audio/transcriptions` — LM Studio, faster-whisper-server, OpenAI API
  2. `/inference` — whisper.cpp standalone (`whisper-server` do brew)
- Se o primeiro retorna 404, tenta o segundo automaticamente. Outros erros (timeout, 500) param o loop
- Permite usar `brew install whisper-cpp` + `whisper-server --port 1235` como alternativa quando o LM Studio nao consegue carregar modelos ASR (bug recorrente em 0.4.x)
- Sem mudancas necessarias na config do usuario alem de trocar o `whisperEndpoint` para a porta correta

## 0.10.0

NOVA FEATURE — Modo JARVIS (push-to-talk + TTS + servidor de voz):

**Push-to-talk no chat:**
- Novo botao de microfone no input area do chat (aparece quando JARVIS ativo)
- Captura audio via MediaRecorder do webview (formato webm/opus, mp4 ou ogg)
- Envia audio em base64 pro extension via postMessage
- Extension faz POST multipart/form-data para `/v1/audio/transcriptions` do LM Studio (OpenAI-compativel)
- Texto transcrito volta pro input — usuario edita ou da Enter
- Estados visuais: gravando (vermelho pulsante), transcrevendo (cyan), inativo

**TTS automatico:**
- Quando `jarvisAutoSpeak` ligado, respostas do agente sao lidas em voz alta via `speechSynthesis` nativo do navegador
- Limpeza inteligente: remove blocos de codigo (```...```), inline code, markdown
- Cap de 1500 chars (TTS lento em respostas muito longas)
- Cancela fala anterior antes de iniciar nova

**Servidor de voz local (pronto para app mobile):**
- `src/services/voice-server.ts` — HTTP server com 3 endpoints
- `GET /health` — health check (sem auth)
- `POST /voice-input` — recebe texto JSON, dispara agente no VS Code
- `POST /transcribe` — recebe audio binario, encaminha pro Whisper, retorna texto
- Bind seletivo: `127.0.0.1` (default, so loopback) ou `0.0.0.0` (rede local pro mobile)
- Token de pareamento UUID gerado ao primeiro start, persistido em settings
- Header `Authorization: Bearer <token>` obrigatorio em todos endpoints (excepto health)
- CORS configuravel, OPTIONS preflight tratado
- Comparacao de token em tempo constante (timingSafeEqual) contra timing attacks

**Novas configuracoes:**
- `jarvisEnabled` (default false) — master switch
- `jarvisAutoSpeak` (default true) — TTS automatico
- `whisperEndpoint` (default `http://localhost:1234`) — LM Studio
- `whisperModel` (default `whisper-1`) — id do modelo
- `whisperLanguage` (default `pt`) — ISO code, vazio = auto
- `voiceServerEnabled` (default false) — sobe o servidor HTTP
- `voiceServerPort` (default 9876)
- `voiceServerExposeNetwork` (default false) — bind 0.0.0.0 vs 127.0.0.1
- `voicePairingToken` — gerado e persistido automaticamente

**UI no painel de configuracoes:**
- Nova secao destacada "🎙 JARVIS" (borda vermelha) com subsecoes:
  - Toggle principal
  - Toggle "Falar respostas em voz alta"
  - Inputs Whisper endpoint/model/language
  - Sub-toggle "Servidor de voz" com port + expose network + botao "Mostrar dados de pareamento"
- Modal de pareamento mostra URL + token + IPs locais detectados

**README:**
- Secao 🎙 JARVIS em destaque
- Passo a passo completo de como configurar Whisper no LM Studio (download, carregamento, identificar id do modelo, testar)
- Documentacao do servidor de voz e endpoints para o futuro app mobile

## 0.9.4

ENCONTRADA A CAUSA RAIZ DEFINITIVA do "Unexpected non-whitespace character after JSON at position N".

0.9.2 e 0.9.3 cobriram o parser SSE, mas o erro persistia. O culpado real era OUTRO `JSON.parse`: o que reconstroi os **argumentos da tool call** apos o streaming terminar.

CENARIO:
- Modelo (Anthropic ou local) recebe `tools: [...]` + `tool_choice: 'auto'`
- Modelo decide chamar uma tool e streama o nome + argumentos em pedacos via `tool_calls` delta / `input_json_delta`
- Os pedacos sao acumulados em `toolArgsRaw`
- No fim do stream, `JSON.parse(toolArgsRaw)` era chamado dentro do try externo
- Se o modelo gerou JSON levemente malformado (acontece quando o stream e cortado, ou quando ha multiplas tool calls colidindo), o `JSON.parse` jogava excecao
- A excecao caia no catch que retornava `__INFRA_ERROR__`, descartando TODO o texto que o modelo ja tinha gerado em paralelo

FIX:
- 3 ocorrencias de `JSON.parse(toolArgsRaw)` / `JSON.parse(raw.function.arguments)` substituidas por `tryParseJsonChunk()` que retorna `null` em vez de jogar
- Se a parse falhar, em vez de matar a chamada, faz fallback gracioso para "resposta de texto" — devolve o texto acumulado e ignora a tool call malformada
- `console.warn` loga os primeiros 200 chars do raw para debug futuro

POR QUE ISSO ACONTECE:
Modelos LLM (especialmente em planejamento HYBRID onde recebem instrucao "gere o plano em texto") as vezes geram texto + tentativa parcial de tool call. O Anthropic envia os 2 streams em paralelo. Quando o stream termina antes da tool call completar, `toolArgsRaw` fica com JSON parcial.

## 0.9.3

Continuacao do fix do parser SSE: 0.9.2 cobria o caso `}data: ` mas
o usuario relatou que `position 77` ainda quebrava — havia outras
variantes de eventos colados.

- **Parser SSE generico**: em vez de procurar padrao especifico
  `}data: `, agora detecta TODAS as posicoes onde um novo prefixo SSE
  comeca no meio de uma linha (`data:`, `event:`, `id:`, `retry:`) e
  separa em fragmentos individuais. Cobre formato Anthropic que mistura
  `event: foo` antes de `data: {...}`
- **`tryParseJsonChunk()` defensivo**: nova funcao exportada que tenta
  o fast path `JSON.parse` primeiro, e se falhar faz scan
  caractere-a-caractere tracking de bracket depth + string boundaries
  para extrair o primeiro objeto JSON balanceado. Lixo apos o objeto
  e ignorado em vez de quebrar a parse
- Aplicado nos 2 handlers SSE (callAI e callAnthropicAI). Se um chunk
  for completamente lixo, o evento e silenciosamente skipado em vez
  de derrubar todo o stream

## 0.9.2

Fix urgente para o erro "Unexpected non-whitespace character after JSON at position N" que aparecia logo apos os primeiros tokens de resposta.

- **Parser SSE tolerante a eventos colados**: quando o servidor (especialmente o Anthropic em respostas rapidas) envia dois eventos SSE no mesmo TCP packet sem `\n` entre eles, o split por linha resultava em strings como `data: {a:1}data: {b:2}` que quebravam o `JSON.parse`. Agora o parser detecta o padrao `}data: ` no meio e separa os eventos antes de tentar parsear
- Aplica em `requestStream` — afeta tanto `callAI` (LM Studio/Ollama) quanto `callAnthropicAI`

## 0.9.1

Foco: corrigir cenarios onde o streaming caia silenciosamente e a UI mostrava apenas "Erro de conexao com o modelo" generico, descartando texto que ja havia sido gerado.

- **Preservacao de texto parcial**: quando o stream cai depois de ja ter gerado tokens (ex: rede instavel, timeout, rate limit no meio da resposta), o texto acumulado e devolvido ao usuario com aviso de interrupcao em vez de descartado. Aplica em `callAI` e `callAnthropicAI`
- **Diagnostico de erro estruturado**: nova funcao `classifyApiError` mapeia a mensagem bruta do HTTP em causa raiz (rate_limit / context_too_large / auth / timeout / connection / server_error / unknown) e gera mensagem especifica para o usuario
- **6 mensagens de erro especificas** no lugar da generica "Erro de conexao":
  - `429 / rate limit` → "Limite de chamadas atingido. Aguarde alguns segundos..."
  - `context too large` → "A conversa excedeu o limite de tokens. Inicie uma nova sessao..."
  - `401 / 403 / unauthorized` → "API key invalida ou sem permissao..."
  - `timeout` → "O modelo demorou demais. Em modelos locais, verifique a memoria..."
  - `connection / ECONNREFUSED` → "Nao foi possivel conectar. Verifique se o LM Studio esta rodando..."
  - `5xx server errors` → "Erro no servidor do provedor. Tente novamente..."
- `console.error` agora loga objeto estruturado `{ reason, rawMessage, partialLen }` para debug
- **ProjectIntel reduzido e configuravel**: cap de 40 → 20 arquivos, max chars/linha de 140 → 120. Libera ~700-1000 tokens em todo prompt
- **Novo toggle "ProjectIntel" nas configuracoes** dentro de nova secao "Otimizacao de contexto". Default: ligado. Desligar e recomendado em modelos < 4B ou monorepos grandes
- `runAgentLoop` aceita `projectIntelEnabled?: boolean` (default true)
- `EucodeSettings.projectIntelEnabled` persistido em globalState

## 0.9.0

Minor bump por mudancas arquiteturais grandes focadas em garantir o desenvolvimento continuo com modelos locais <= 10B params:

**3 novos servicos especializados (foundation para Fase 1):**

- `ProjectIntelService` ([src/services/project-intel.ts](src/services/project-intel.ts)): indice leve de simbolos exportados por arquivo do workspace, com cache por mtime. Resumo compacto (40 arquivos, 140 chars/linha) injetado no system prompt em cada rodada — o modelo encontra arquivos por nome de funcao/classe sem precisar ler todos. Suporta TS/JS/Python/Go/Rust nativamente, hooks para outras linguagens. Cap de 400 arquivos e 200KB/arquivo para nao explodir em monorepos
- `ExecutionGuardService` ([src/services/execution-guard.ts](src/services/execution-guard.ts)): centraliza 6 guards de invariante que antes estavam espalhados pelo loop.ts (dumped code in chat, wrong file edit, build pending no command, command failed, build not passed, model planning). Cada guard e uma funcao pura testavel. Inclui detector de loop (mesma tool + mesmos args 3+ vezes seguidas)
- `TaskDecomposerService` ([src/services/task-decomposer.ts](src/services/task-decomposer.ts)): detecta macro-tarefas via heuristica local + LLM pago. Quebra em 2-8 sub-tarefas auto-contidas (cada uma cabe em uma rodada do modelo local). Inclui `validateStep()` que pede ao pago para validar resultado de cada sub-tarefa antes de avancar (step validation com aprovacao/rejeicao + correctionPrompt opcional)

**Slider de Intensidade HYBRID (25/50/75/100%):**

- Novo controle nas configuracoes: 4 niveis de uso do LLM pago. Permite o usuario calibrar custo vs robustez
- `25%` — Minimo: apenas recovery critico quando o modelo trava de vez
- `50%` (default) — Equilibrado: recovery + planejamento de tarefas grandes
- `75%` — Agressivo: adiciona validacao entre sub-tarefas (step validation)
- `100%` — Maximo: todos os gatilhos (planejamento, verificacao de escrita, verificacao de build, recovery, validacao)
- Cada `HybridReason` tem um threshold minimo de intensidade. `askSupport()` faz gating automatico via `hybridAllowsTrigger()`
- Slider segmentado de 4 botoes no painel de config, hint dinamico explica o que cada nivel faz

**AUTO mode mais resiliente:**

- Cap de tentativas aumentado de 5 para **15**
- Recovery via HYBRID acontece em cada multiplo de 4 (tentativas 4, 8, 12) em vez de apenas no penultimo strike
- Mensagem de recovery inclui contador `Tentativa N/15` para o pago entender a urgencia

**ProjectIntel injetado no system prompt:**

- Antes do contextBlock e ragContext, o modelo recebe lista compacta de simbolos do projeto
- Cabecalho `# PROJECT INDEX (N files indexed)` seguido de `path — symA, symB, symC` por arquivo
- Skip em CHAT mode (irrelevante para conversa livre)

## 0.8.11

Foco: melhorar comportamento do AUTO+HYBRID em tarefas de build/package onde o modelo local (14B, 2048 ctx) parava apos editar arquivos sem rodar o comando de build.

- **System prompt AUTO reforcado** com regras CRITICAS para tarefas de build/package/compile/deploy/vsix/release: sequencia obrigatoria de read → edit → run_command → verify; proibido editar duas vezes consecutivas sem rodar build no meio; proibido declarar pronto sem verificar artefato no disco
- **Plano HYBRID mais conciso**: novo system prompt instrui o pago a gerar 3-7 steps em paths RELATIVOS, sob 200 palavras (antes podia gerar 1000+ tokens com paths absolutos repetidos). Cap de output reduzido de 600 para 350 tokens — sobra ~700 tokens a mais no contexto do local
- **Plano HYBRID exige step de build + verificacao** quando a tarefa pede build/compile/package: instrucao explicita pro pago incluir `run_command` + `list_directory` no plano
- **Novo detector `buildPendingNoCommand`** como safety net: se o prompt do usuario mentions build/package/compile/deploy/vsix/release/marketplace E o modelo editou arquivos sem rodar nenhum comando de build, o nudge agora e especifico: "Voce editou arquivos mas NAO rodou o comando de build. Execute run_command agora com o comando apropriado. Depois use list_directory para verificar o artefato"
- Novo helper `lastBuildAttempted(messages)`: varre as tool_calls da rodada procurando `run_command` com termos de build (build, compile, package, tsc, vsce, webpack, rollup, esbuild, jest, vitest, pytest, cargo build, go build, mvn, gradle)

## 0.8.6

- **NOVO: Modo CHAT** — segmented control DEV/CHAT no dropdown de Modos. Em CHAT o agente conversa livremente sem tools de codigo, sem RAG, sem memoria de sessao. Util para perguntas gerais, analise de sites (com web_search se habilitado), brainstorming
- Em CHAT, AUTO e HYBRID sao automaticamente desabilitados (visualmente e funcionalmente)
- System prompt dedicado em CHAT_SYSTEM_PROMPT — conversacional, sem ceremonia de coding agent
- effectiveAutoMode / effectiveHybridConfig: CHAT forca ambos para off no runAgentLoop sem afetar a preferencia do usuario (volta ao estado anterior ao retornar para DEV)
- Tools filtradas em CHAT: so web_search disponivel (se habilitado pelo usuario), tools de leitura/escrita/execucao escondidas
- Reorganizacao do header: novo dropdown "Modos" agrupa DEV/CHAT + Auto + Hybrid em um unico botao limpo. Antes eram 2 botoes separados (Hybrid e Auto BETA) no header
- BETA removido do botao Auto
- Resumo compacto no botao Modos mostra o estado ativo (ex: "Modos · AUTO · HYBRID" ou "Modos · CHAT")
- Badge "CHAT" + borda lateral azul-violeta nas mensagens enviadas em modo CHAT, para diferenciar visualmente no historico
- HistoryEntry estendido com campo opcional `mode` ('dev' | 'chat') — persistido entre sessoes
- agent_response inclui mode na mensagem para o webview pintar a bubble do agente

## 0.8.5

- Republicacao de 0.8.4 com bump de versao (sem mudancas funcionais)

## 0.8.4

- **NOVO: Memoria persistente por sessao** em `.eucode/memory/session_<id>.json` com 3 secoes: `stack` (detectado automaticamente), `approvedCommands` (persistidos), `decisions` (notas)
- src/services/memory-service.ts: loadSessionMemory, rememberApprovedCommand, rememberDecision, detectAndRememberStack, buildMemorySummary, dumpMemoryAsJson, deleteSessionMemory
- Detector de stack na primeira rodada: le package.json (Node + frameworks como nextjs/react/vue/svelte/express/nestjs/jest/vitest), requirements.txt/pyproject.toml/Pipfile (Python + django/flask/fastapi), Cargo.toml (Rust), go.mod (Go), pom.xml/build.gradle (Java/Kotlin), pubspec.yaml (Dart/Flutter)
- Resumo de memoria injetado no system prompt em toda rodada (cap de 6 decisoes + 8 comandos recentes)
- 2 novas tools para o agente: `memory_remember` (salvar nota, max 500 chars, dedup) e `memory_read` (ler memoria completa)
- Comando `/lembrar <texto>` no chat para o usuario gravar manualmente — interceptado antes de chamar o agente
- Comandos "Permitir na sessao" agora persistem em disco: nao precisa reaprovar apos reload
- **Reorganizacao de arquivos do plugin para `.eucode/`**: novo src/services/workspace-init.ts cria a pasta com layout padronizado na primeira abertura do chat
- Layout: `.eucode/.gitignore` (ignora memory/), `.eucode/eucodeIgnore`, `.eucode/eucode.json`, `.eucode/memory/session_*.json`
- Migracao automatica e silenciosa: `.eucodeIgnore` e `eucode.json` da raiz sao movidos para `.eucode/` (fs.rename com fallback para fs.copyFile)
- Notificacao info com botao "Abrir pasta" lista os arquivos migrados na primeira execucao apos o update
- utils/ignore.ts: prefere `.eucode/eucodeIgnore` mas mantem retrocompat com `.eucodeIgnore` na raiz
- custom-commands.ts: prefere `.eucode/eucode.json` (workspace) ou `~/.eucode/eucode.json` (global)
- Deletar sessao via painel remove o session_<id>.json correspondente (sem garbage collection)
- Botao "Abrir memoria da sessao atual" + nova secao colapsavel "Memoria da sessao" nas configs
- Handlers no extension: `remember_decision`, `remember_decision_result`, `open_memory_file`
- Atualizado scope label de "eucode.json na raiz" para ".eucode/eucode.json"
- README com nova secao "Memoria persistente por sessao" + secao ".eucode/ — pasta de configuracao"

## 0.8.3

- Botao HYBRID do header agora respeita o master switch das configuracoes: se HYBRID nao estiver ativado em Configuracoes → HYBRID, o botao fica desabilitado (opacidade reduzida, cursor not-allowed)
- Click no botao desabilitado mostra alerta orientando o usuario a ativar nas configuracoes primeiro
- Desativar HYBRID nas configuracoes forca o botao do header para off automaticamente
- Ativar HYBRID nas configuracoes nao liga o botao automaticamente — usuario clica para usar (separa intencao "permitido" de intencao "usar agora")

## 0.8.2

- **NOVO: Comandos personalizaveis em eucode.json** — defina atalhos `/comando` que expandem em prompts completos. Cada comando pode opcionalmente forcar AUTO e/ou HYBRID ao rodar
- Estrutura do arquivo: array de objetos `{ command, prompt, description?, autoMode?, hybridMode? }`. Validacao com mensagens de erro nao-bloqueantes (comandos invalidos sao ignorados e logados)
- Escopo configuravel (toggle nas configs): **workspace** (`eucode.json` na raiz do projeto, committable) ou **global** (`~/.eucode/eucode.json`, pessoal). So um ativo por vez
- Autocomplete inline quando o usuario digita `/` no chat: dropdown mostra comandos disponiveis com icone categorizado (bolt = AUTO, diamond = HYBRID, auto_awesome = ambos, terminal = nenhum)
- Navegacao por teclado: setas ↑/↓ para selecionar, Tab para aceitar, Esc para fechar
- Hot reload automatico via `vscode.workspace.createFileSystemWatcher` (workspace) ou `fs.watch` (global, debounced 200ms) quando o arquivo e editado
- Banner amarelo "Salvar como comando" aparece automaticamente quando o usuario envia prompt com 30+ palavras — clique abre dialog pre-preenchido
- Dialog dedicado para criar comando: campos nome, descricao, prompt, toggles AUTO e HYBRID, radio de escopo. Validacao client-side + erro do backend (ex: duplicata)
- Nova secao colapsavel "Comandos personalizaveis" no painel de config com radio de escopo e botao "Abrir eucode.json"
- Botao "Abrir eucode.json" cria o arquivo vazio (`[\n]`) se nao existir e abre no editor para edicao
- src/services/custom-commands.ts: loadCommands, appendCommand, parseSlashInput, watchCommandsFile
- 3 novos handlers no extension: `save_command`, `open_commands_file`, `change_commands_scope`
- README com secao dedicada a comandos personalizaveis (estrutura, escopo, hot reload, banner, como usar)

## 0.8.1

- **NOVO: Autocomplete inline** — sugestoes de codigo enquanto voce digita (texto fantasma cinza, aceita com Tab). Debounce de 500ms, cancela requests obsoletos quando o cursor move, contexto de 30 linhas antes + 5 depois. Skip automatico em plaintext/markdown/log/git-commit
- **NOVO: Fix with Eucode** — lampada de Quick Fix em erros do editor + item de menu de contexto para refatorar selecao. Confirmacao com 3 botoes (Aplicar / Visualizar / Cancelar), Visualizar abre diff lateral antes de aplicar
- Ambos os recursos seguem a logica HYBRID: local primeiro, suporte (Claude/GPT/Gemini) como fallback quando o local retorna vazio ou fraco
- Confirmacao do Fix informa se a sugestao veio do local ou do suporte HYBRID
- Camada unificada completion-service.ts: getCompletion(settings, req) chama o modelo local em modo non-streaming e ja faz o fallback transparente
- Defaults: ambas as features sao opt-in (desligadas por padrao) — usuario habilita nas configuracoes
- Novo painel colapsavel "Recursos do Editor" com toggles individuais para autocomplete e Fix
- "Ferramentas disponiveis" tambem agora e um painel colapsavel — reduz o tamanho visual do painel de configuracoes
- Comando `eucode-ia.fixWithEucode` exposto no command palette + menu de contexto (gated por context key)

## 0.8.0

- **NOVO: Modo HYBRID** — IA local + IA paga (Anthropic / OpenAI / Gemini) como suporte estrategico. Opcao A (consultor textual silencioso): o pago nao chama tools, apenas injeta orientacao no contexto do local
- 5 gatilhos para a IA paga: planejamento inicial, verificacao apos escrita (V1 deterministica + V2 semantica), recuperacao de erro de comando, recuperacao de erro de sintaxe persistente, recuperacao quando o local trava
- Cliente hybrid-client.ts com adaptadores para Anthropic (messages API), OpenAI (chat/completions) e Gemini (generateContent). Timeout 30s, modo degradado em erro
- Botao HYBRID no header (cyan #00d4ff quando ativo) ao lado do AUTO
- Painel de configuracoes ganha secao destacada HYBRID: dropdown provedor, API key, modelo (default por provedor)
- Defaults: claude-sonnet-4-6 / gpt-4o / gemini-2.0-flash-exp
- Timeline com items de suporte alinhados a direita, cyan azul-neon, badge "via Claude/GPT/Gemini" + motivo + detalhe + meta (tokens/tempo)
- Telemetria comparativa: chip "Divisao Local x Suporte" no final da rodada em 3 dimensoes (chamadas / tokens / tempo, formato % / %)
- API keys armazenadas localmente em globalState, nunca enviadas para servidores alem do proprio provedor
- README com secao HYBRID em destaque imediatamente apos a apresentacao do plugin

## 0.7.4

- Parser de stack trace na saida de comandos: extrai caminhos file.ext:line:col e popula counters.lastErrorFiles
- Detector de arquivo errado em modo AUTO: se o erro aponta para arquivo A mas o modelo editou arquivo B, nudge especifico avisa "WRONG FILE. You edited X but the error is in Y"
- run_command detecta runtime errors em processos long-running: server inicia mas joga TypeError/500 nao e mais reportado como sucesso
- Bloco ERROR LOCATION incluido em todos os nudges de comando falho com paths + summary destacados
- Status visivel para resposta vazia: "Modelo retornou vazio — recarregando contexto (tentativa N/3)" substitui itens silenciosos com bullet
- Botao "Tentar mais 5 vezes" no chat quando [AUTO PAUSADO]: click reenvia mensagem de continuacao sem o usuario reescrever prompt
- Status "Compactando contexto..." removido da timeline (ruido — pruning continua acontecendo em silencio)
- Todos os nomes de arquivo na timeline destacados em amarelo, nao apenas o primeiro
- README: tabela de modelos por tipo de tarefa (<7B, 7B-13B, 30B+) com limitacoes praticas
- README: recomendacao do Ministral 3 14B Reasoning para hardware potente, com requisitos minimos por SO (macOS Apple Silicon, Windows/Linux com GPU NVIDIA/AMD, CPU-only) e configuracao de sampling especifica
- README: nota explicita sobre comecar com Context Length 4096 antes de subir para 256k

## 0.7.3

- Todos os nomes de arquivo na timeline destacados em amarelo, nao apenas o primeiro: listas como "Abertos no editor: a.ts, b.tsx, c.json" agora tem cada arquivo pintado individualmente para identificacao rapida

## 0.7.2

- Arquivo criado/editado abre automaticamente em evidencia no editor (preview: false, preserveFocus: true), com throttle de 1.5s por path
- Modo AUTO nao desiste mais ao receber erro de comando: novos counters lastCommandFailed e lastBuildPassed forcam continuacao ate o build passar com exit code 0
- run_command sinaliza falhas explicitas ao modelo com prefixo [FAILED exit=N] e instrucao "diagnose and fix"
- Detector de codigo dumped no chat: se o modelo escrever bloco de codigo grande (>200 chars) sem chamar tool, loop em AUTO injeta correcao forcando uso de write_local_file/edit_file
- edit_file com old_string vazio nao falha mais com erro terminal: cria arquivo novo automaticamente ou retorna mensagem explicativa com opcoes acionaveis
- Erro "old_string not found" agora inclui preview do arquivo e instrucao para chamar read_local_file primeiro
- System prompt do AUTO reescrito com regras estritas e exemplos negativos (proibido terminar com "vou tentar")
- [AUTO PAUSADO] retorna motivo especifico do bloqueio quando atinge cap de 5 tentativas
- Hard timeout de 5 min em run_command: SIGTERM + SIGKILL apos 2s, exit code 124 (convencao GNU timeout)
- Loop guard de tool repetida: 3+ chamadas identicas disparam [LOOP DETECTED] forcando mudanca de abordagem
- Fila de mensagens injetadas durante chamadas lentas (substitui slot unico last-write-wins)
- emitTelemetry helper extraido: telemetria sempre emitida em todos os pontos de saida do loop
- Diagnostics check usa counters.filesWritten em vez de filesReadThisRound (correto para detectar erros em arquivos modificados)
- Guard rapido em detectEscapedToolCall: evita CPU spike em respostas longas sem hints de tool call
- Remocao de variavel morta filesWrittenThisRound

## 0.7.1

- Modo AUTO: cache de leituras por round — read_local_file e list_directory retornam resultado cacheado, eliminando releituras repetidas do mesmo arquivo
- Modo AUTO: loop infinito de leitura eliminado — isGarbage agora so dispara em respostas completamente vazias, nao em respostas curtas legitimas
- Modo AUTO: pruning preventivo aumentado para keepPairs=3, evitando que o modelo perca o contexto dos resultados das ferramentas recentes
- Modo AUTO: modelo forcado a agir quando retorna texto sem ter escrito nenhum arquivo (Stop planning — act now)
- Modo AUTO: verificacao automatica de erros do editor apos resposta final — agente continua corrigindo ate os erros de TypeScript/build desaparecerem
- Modo AUTO: warnings do VS Code ignorados — somente [ERROR] bloqueia o loop; avisos de schema do editor nao causam mais travamento
- Modo AUTO: historico do ultimo par incluido para o modelo nao perder contexto da conversa anterior
- Modo AUTO: maxSteps reduzido de 200 para 40; instrucao clara de finalizacao no system prompt
- Modo AUTO: pendingActionStreak limita a 3 tentativas de descricao sem acao antes de retornar
- Telemetria ao vivo durante streaming: contador de tokens e tokens/s atualizados em tempo real na timeline via requestAnimationFrame
- Telemetria: item "Gerando" criado ao primeiro chunk, atualizado continuamente, finalizado com dados definitivos do servidor ao concluir
- Telemetria: item live removido automaticamente se o stream for interrompido por tool call (era preamble, nao resposta final)

## 0.7.0

- Suporte a RAG opcional via Chroma — banco vetorial local configuravel nas settings (toggle + endpoint + collection)
- RAG injeta contexto semantico relevante no system prompt antes de cada resposta; timeout de 5s, nunca bloqueia o chat
- .eucodeIgnore: arquivo de filtro gitignore-style na raiz do workspace para excluir arquivos/pastas do contexto do agente
- Telemetria de desempenho na timeline: chips com tokens/s, prompt tokens e tempo total de resposta ao final de cada rodada
- Distincao entre erro de infraestrutura (OOM, conexao) e contexto cheio — sentinel __INFRA_ERROR__ retorna mensagem direta sem retry
- Sentinel __ABORTED__ para cancelamento pelo usuario, separado de outros erros
- Notificacao nativa macOS via osascript quando VS Code nao esta em foco

## 0.6.3

- Timeline persistente: texto do LM permanece visivel ao iniciar nova tool call — convertido em markdown fixo em vez de sumido
- Timeline nao fecha ao finalizar: a bolha do agente permanece no chat com toda a timeline visivel para o usuario ler no seu tempo
- Correcao de ID duplicado: cada rodada do agente tem sua propria timeline isolada, evitando que status e texto fossem para a rodada errada
- Recuperacao automatica de contexto em ambos os modos (normal e Auto): resposta vazia ou truncada dispara poda progressiva e retry silencioso sem mostrar erro ao usuario
- Poda preventiva calibrada para 2048 tokens: limites de output de ferramentas ajustados, historico reduzido para 1 par
- Notificacao nativa do macOS via osascript quando o VS Code nao esta em foco
- Timeline colorida por resultado: itens ficam vermelhos quando o comando falha (exit code != 0), verdes quando bem-sucedido
- Nome de arquivo destacado em amarelo dentro dos itens da timeline
- System prompt compactado (~50% menor) para preservar tokens para o trabalho do agente

## 0.6.2

- Timeline colorida por tipo de acao: leituras de arquivo em azul, escritas/edicoes em amarelo, comandos/git/busca em verde-azulado
- Classificacao automatica de itens da timeline pelo prefixo do status (Reading, Writing, Editing, Running, git, Searching)
- Cores aplicadas ao completar o item (done), mantendo branco enquanto ativo para nao distrair durante execucao

## 0.6.1

- Suporte nativo a API Anthropic (Claude): provider dedicado com endpoint `/v1/messages`, headers `x-api-key` e `anthropic-version`, conversao automatica do historico para o formato Anthropic (tool_use, tool_result)
- Streaming de respostas em tempo real: tokens aparecem no chat conforme sao gerados, para todos os provedores (SSE para OpenAI-compat e Anthropic)
- Terminal separado da bolha de resposta: output de comandos exibido em row propria acima do texto gerado, sem mistura de conteudo
- Texto streaming em branco puro com `white-space: pre-wrap`; markdown renderizado apenas na resposta final completa
- Controle granular de ferramentas: painel no config com toggle liga/desliga por ferramenta (explorar diretorios, ler, editar, escrever, buscar, diagnosticos, terminal, git, web search, checklist)
- Modelos Claude sugeridos como chips clicaveis no config quando provider e Anthropic (Opus 4.7, Sonnet 4.6, Haiku 4.5)
- Campo Host ocultado automaticamente ao selecionar Anthropic; API Key torna-se obrigatoria
- Verificacao de conexao Anthropic via `GET /v1/models` (leve, sem custo de token)
- Erros da API propagados com mensagem detalhada (body JSON do erro exposto ao usuario)

## 0.5.0

- Edicao cirurgica com `edit_file`: substitui apenas o trecho exato do arquivo sem sobrescrever o restante — ferramenta preferencial para edicoes parciais
- Integracao git completa com `run_git`: operacoes read-only (status, log, diff, branch) executam direto; operacoes que modificam estado (commit, push, checkout) exigem confirmacao; destrutivas (reset --hard, push --force) sao bloqueadas
- Diagnosticos do editor com `get_diagnostics`: agente consulta erros e warnings do VS Code diretamente, sem pedir para o usuario copiar mensagens de erro
- Busca avancada com ripgrep: `search_in_workspace` usa `rg` quando disponivel (mais rapido, com contexto por arquivo), com fallback automatico para grep
- Permissoes dinamicas de comandos: whitelist fixa removida; cada comando exibe dialog com tres opcoes — Bloquear, Permitir uma vez, Permitir na sessao
- Web search com `web_search`: busca via DuckDuckGo Instant Answer API sem chave de API, com fallback para scraping HTML
- Checklist de tarefas na UI: agente pode atualizar um painel de progresso ao vivo dentro da bolha de loading durante tarefas multi-step (`todo_update`)
- System prompt e todas as instrucoes para o LLM reescritos em ingles para melhor desempenho com modelos locais
- Integracao git: `run_command` para git substituido por ferramenta dedicada `run_git` com controle de seguranca por categoria de operacao

## 0.4.1

- Protecao contra perda de conteudo em edicoes: write_local_file em arquivo existente exige read_local_file previo na mesma rodada
- Prompt reforçado: regras explicitas para preservar conteudo acumulado ao editar arquivos com multiplas solicitacoes

## 0.4.0

- Notificacoes do sistema funcionando corretamente: rastreia foco via onDidChangeWindowState em vez de checar vscode.window.state.focused no momento da chamada
- Notifica quando agente conclui tarefa e quando aguarda aprovacao de arquivo, sempre que o VS Code nao estiver em foco

## 0.3.9

- Correcao: modelo retornando vazio apos tool call agora continua o loop em vez de encerrar com "Nao foi possivel obter resposta"
- Historico filtrado: respostas de erro nao sao mais enviadas ao modelo como contexto (evita contaminacao do comportamento)

## 0.3.8

- Notificacao ao usuario quando o agente conclui a tarefa e o VS Code nao esta em foco
- Notificacao corrigida para usar vscode.window.state.focused (janela do sistema), nao visibilidade do painel

## 0.3.7

- Botao Stop com mesmo tamanho e estilo do botao Enviar (alinhamento corrigido)
- Barra de contexto acima do input mostra os arquivos abertos no editor, atualiza ao trocar de aba
- Botao Injetar aparece no lugar de Enviar durante execucao do agente
- Protecao contra remocao de codigo: write_local_file verifica referencias externas antes de remover simbolos
- Regra de remocao adicionada ao prompt: busca obrigatoria antes de apagar funcoes ou exports
- Botao Stop e Enviar nivelados verticalmente com align-items center

## 0.3.6

- Botao Stop para abortar execucao do agente a qualquer momento
- Injecao de mensagem durante execucao: usuario pode enviar mensagem enquanto agente roda
- Terminal unico: fecha bloco anterior ao iniciar novo comando
- Modo auto sem limite de passos: step reseta a cada tool call, limite de 200 iteracoes

## 0.3.5

- Modo Automatico (Beta): botao no header que ativa escrita direta de arquivos sem card de aprovacao
- Apos cada write_local_file no modo auto, agente roda os testes automaticamente e corrige falhas em loop
- Deteccao ampliada de acoes fingidas: modelo nao consegue mais dizer "eu criei", "eu removi", "executei os testes" sem ter chamado a ferramenta
- Em modo auto, mensagem de retorno explicita instrui o modelo a usar a ferramenta em vez de descrever
- Botao Auto (Beta) fica verde quando ativo, com tooltip descritivo

## 0.3.4

- Prompt reescrito: instrui o agente a explorar o workspace com ferramentas antes de responder qualquer pergunta sobre o projeto
- Analise de imagem: temperature reduzida para respostas mais diretas, filtro de limpeza remove raciocinio interno exposto por modelos locais
- Regras mais claras contra exposicao de raciocinio interno (Goal, Context, Action Plan, etc.)

## 0.3.3

- Correcao de workspace: ignora raiz do sistema operacional quando nenhum projeto valido esta aberto
- Aviso claro ao usuario quando nenhuma pasta de projeto esta aberta no VS Code

## 0.3.2

- Icone [E] na Activity Bar: acesso rapido ao chat sem precisar digitar comando
- Chat registrado como WebviewView — abre como aba no painel lateral, pode ser arrastado para qualquer posicao
- Icone SVG monocromatico [E] otimizado com proporcoes balanceadas

## 0.3.1

- Multiplas sessoes de chat com titulo gerado automaticamente da primeira mensagem
- Painel de sessoes no header: lista conversas anteriores, permite carregar ou excluir individualmente
- Botao "Novo chat" inicia sessao limpa sem perder o historico anterior
- Card de aprovacao de arquivo some do chat apos aceitar ou rejeitar
- Agente auto-continua ao detectar mais padroes de acao pendente: "vou refatorar", "vou corrigir", "vou focar", "enquanto isso" e variantes em ingles
- Janela de deteccao de acao pendente ampliada de 4 para 6 linhas
- Limite de passos do agente aumentado de 10 para 20
- Status contextual exibido diretamente na bolha de loading ao lado das 3 bolinhas, substituindo o status-bar externo
- Terminal inserido dentro da bolha de loading (abaixo do status), eliminando quebra de layout
- Prompt simplificado: instrucoes diretas e imperativas, sem secoes que o modelo usava como template de raciocinio

## 0.3.0

- Diff estilo VS Code no card de aprovacao: algoritmo Myers com diff real linha a linha, numeros de linha antes/depois em colunas separadas, contexto de 3 linhas ao redor das alteracoes e separador de hunk entre blocos distantes
- Syntax highlight no diff com as cores exatas do tema VS Code dark (keywords, strings, comentarios, tipos)
- Agente sempre escreve o arquivo diretamente via ferramenta — nunca mais exibe codigo no chat pedindo para o usuario aplicar manualmente
- Respostas sem raciocinio interno exposto: analises, estrategias e propostas proativas removidas das respostas
- Terminal em tempo real com bloco fixo e status-bar fora do scroll, eliminando quebra de layout
- Parsing robusto de tool call: reconhece JSON com tool_calls[], formato direto e tags de modelos locais
- Processos longos (npm start, node, python) resolvem automaticamente apos detectar servidor pronto ou timeout de 8s
- Status contextual no lugar de "Passo X/10 pensando": mensagens descritivas por acao
- Agente auto-continua quando modelo anuncia acao sem executar ("vou criar", "agora vou", etc.)

## 0.2.9

- Terminal em tempo real no chat: saida aparece linha a linha diretamente no chat via streaming com `spawn`
- Bloco de terminal com estilo proprio (fundo escuro, texto claro) separado visualmente da resposta do agente
- Saida de stdout e stderr transmitida via streaming, substituindo abordagem que acumulava tudo e exibia so no final

## 0.2.8

- Campo Modelo no painel de configuracoes: o usuario especifica o nome exato do modelo carregado
- Se o campo ficar vazio, o servidor usa o modelo padrao que estiver carregado
- Modelo configuravel funciona com LM Studio, Ollama e qualquer provedor OpenAI-compativel

## 0.2.7

- Icones Material Symbols Rounded em toda a interface: configuracoes, camera, enviar, fechar, historico, copiar codigo, aceitar/rejeitar arquivos
- Botao de envio agora exibe icone de seta + texto
- Avatar do agente substituido por icone robot; avatar do usuario exibido com icone de pessoa

## 0.2.6

- Aprovacao de edicao de arquivos: antes de gravar qualquer arquivo, o agente exibe um card no chat com o conteudo antes e depois (diff visual) — o usuario aceita ou rejeita com um clique
- Arquivos novos mostram badge "Novo" em verde; arquivos editados mostram badge "Editar" em amarelo
- Se rejeitado, o agente recebe feedback e pode tentar uma abordagem diferente
- Respostas mais rapidas: limite de passos reduzido de 15 para 10, historico enviado ao modelo reduzido de 8 para 5 pares
- Historico removido do bloco de sistema (era enviado em duplicata)

## 0.2.5

- Historico de conversa isolado por workspace: cada pasta/projeto mantem seu proprio contexto de chat
- Ao trocar de workspace no VS Code, o historico e recarregado automaticamente para o contexto correto
- Historico persistido via globalState do VS Code por chave de workspace
- Agente responde no idioma do usuario: portugues por padrao, mas adapta se a conversa for em outro idioma

## 0.2.4

- Novo tema visual: fundo escuro profundo com accent azul (#3a7bd5)
- Avatares de mensagem, bubbles de usuario com gradiente azul-escuro e borda destacada
- Animacao de carregamento com tres pontos em bounce
- Blocos de codigo redesenhados com label de linguagem

## 0.2.3

- Botao "Retomar conversa" no header: historico da sessao anterior restaurado com um clique
- Chat nao reinicia mais ao mudar de aba no VS Code (retainContextWhenHidden)
- Timeout de resposta aumentado para 10 minutos

## 0.2.2

- Correcao de leitura de arquivos: dotfiles como .gitignore e .env agora aparecem na listagem
- Correcao do loop do agente: sequencia assistant + tool segue o formato correto da API
- Historico limpo na inicializacao: entradas de erro de conexao removidas automaticamente

## 0.2.1

- Correcao de conexao HTTP com o LM Studio — erro de protocolo SSL ao usar http://localhost

## 0.2.0

- Suporte a multiplos provedores de IA: LM Studio, Anthropic, Ollama e qualquer servidor OpenAI-compativel
- Campo de API Key no painel de configuracao (opcional para servidores locais)
- Indicador de conexao no header
- Ping automatico no servidor ao abrir o chat e apos salvar configuracoes

## 0.1.0

Lancamento inicial do Eucode IA.

- Chat com agente autonomo integrado ao workspace
- Leitura, criacao e edicao de arquivos via ferramentas
- Busca por simbolos e padroes no codigo com grep
- Execucao de comandos no terminal com lista de permissoes
- Analise de imagens (screenshots, diagramas, wireframes)
- Historico persistente entre sessoes
- Configuracao de host para uso em rede local ou VPN
