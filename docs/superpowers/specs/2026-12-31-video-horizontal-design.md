# Vídeo vertical e vídeo horizontal: design

Data: 2026-12-31. Base: `origin/main` em 280d7cca3.
Mockup: https://claude.ai/artifact/7s6pbJqH9d1pVxydXcv2Hr

## 1. Intenção

Uma agência perguntou no suporte se haveria vídeo horizontal. O Mesaas já aceita e publica um 16:9
pelo formato "Vídeo vertical", mas o nome do formato, a sugestão de 9:16 e o quadro do Hub dizem o
contrário. Quem planeja um vídeo deitado precisa conseguir dizer isso, e quem sobe um arquivo que
não combina com o formato precisa ser avisado.

Sucesso: a equipe escolhe "Vídeo horizontal" no post ou na linha editorial, sobe o 16:9 sem ver
aviso, o cliente aprova vendo o vídeo grande e o post sai como hoje.

## 2. Decisões

Do Eduardo (2026-12-31):

1. O seletor tem dois formatos: Vídeo vertical e Vídeo horizontal.
2. Arquivo que não combina com o formato escolhido gera uma sugestão de troca, nos dois sentidos.
3. A orientação fica num campo à parte. O `tipo` continua `reels`.

Propostas nesta spec, para ele conferir:

4. Nada muda sozinho, e a sugestão nunca bloqueia salvar, enviar ao cliente ou agendar.
5. "Manter assim" vale por navegador, para aquele arquivo naquele formato.
6. Vídeo quadrado ou quase quadrado não gera sugestão.
7. O Post Express grava a orientação pelo arquivo, sem perguntar.
8. Posts antigos não são reclassificados (§9).
9. Um vídeo sozinho num post de Imagem também gera a sugestão, para o formato de vídeo que combina. Post novo nasce como Imagem, então esse é um caminho comum.
10. "Criar posts" da linha editorial trata os dois vídeos como formatos separados, cada um com seu modelo de processo.
11. O horizontal tem cor própria, laranja `#f97316`, para se distinguir nos calendários.

## 3. Objetivos, não objetivos e anti-objetivos

Objetivos: os dois formatos no editor (desktop e celular), no post avulso, na linha editorial, no
Post Express, nos filtros e calendários, nos rótulos do Hub e no MCP; a sugestão; o ajuste de
proporção com 16:9; o quadro do Hub adaptado.

Não objetivos:

- Publicar no YouTube. A fase de Shorts tem spec própria (`2026-10-29-youtube-google-meu-negocio-design.md`).
- Mudar a publicação no Instagram ou no TikTok.
- Separar horizontal de vertical em relatórios, analytics e Rewind. Os dois contam como Reels.
- Orientação em Stories, Carrossel ou Imagem.
- Orientação na importação de planilha: "vídeo horizontal" entra como `reels` vertical, e a sugestão
  aparece quando o arquivo subir.
- Mudar os e-mails ao cliente (`_shared/email/tokens.ts`): eles já usam nomes próprios ("Feed",
  "Reels") e seguem dizendo "Reels" para os dois.
- Mudar os cards do MCP (`apps/mcp-widgets`): seguem mostrando "Reels", sem subir `CARDS_URI`.

Anti-objetivos:

- Um post que funcionava deixar de publicar por causa da orientação.
- Prometer como o Instagram ou o TikTok exibe o vídeo.

## 4. Abordagens consideradas

|                      | Campo à parte (escolhida)         | Novo valor de `tipo`                                                  | Só derivar do arquivo |
| -------------------- | --------------------------------- | --------------------------------------------------------------------- | --------------------- |
| Publicação           | Não muda                          | Toda regra presa a `reels` precisa mudar                              | Não muda              |
| Planejar sem arquivo | Sim                               | Sim                                                                   | Não                   |
| Custo                | Migration, 4 functions, CRM e Hub | Migration, CHECKs, triggers, quase todas as telas e functions de post | Só frontend           |

A terceira foi descartada porque o Eduardo quer escolher o formato antes do arquivo. A segunda foi
descartada pelo risco: `tipo = 'reels'` decide reel de teste, vídeo do TikTok e limites de legenda.

## 5. Dados

Migration `20261231000001_video_orientacao.sql` (renumerar acima do fim de `main` ao abrir o PR):

```sql
ALTER TABLE public.workflow_posts
  ADD COLUMN video_orientacao text NOT NULL DEFAULT 'vertical'
  CHECK (video_orientacao IN ('vertical', 'horizontal'));
ALTER TABLE public.linha_editorial_itens
  ADD COLUMN video_orientacao text NOT NULL DEFAULT 'vertical'
  CHECK (video_orientacao IN ('vertical', 'horizontal'));
```

- **Normalização:** um trigger `BEFORE INSERT OR UPDATE` em cada tabela grava `'vertical'` quando
  `tipo <> 'reels'`. O campo só tem sentido em `reels`, e assim um post que vira Imagem e volta a
  vídeo não guarda uma escolha velha. Em `linha_editorial_itens` ele precisa rodar antes do
  `linha_item_guard`, para a comparação de linha convertida ver o valor final. Triggers BEFORE
  rodam em ordem alfabética, então o nome não pode começar com `zz_`.
- **Grants:** `linha_editorial_itens` tem grants por coluna. Incluir
  `GRANT INSERT (video_orientacao), UPDATE (video_orientacao) ... TO authenticated`. O SELECT é da
  tabela. `workflow_posts` não tem grant por coluna.
- **Funções recriadas** a partir da definição mais recente no momento do PR, copiadas sem outra mudança:
  - `_clone_post_row` (hoje em `20261111000001`): copiar o campo ao duplicar post e fluxo;
  - `linha_editorial_converter` (hoje em `20261117000004`, linha 1491): levar o campo do item ao post;
  - `linha_item_guard` (hoje em `20261031000004`, não a versão de `…000001`, que recusava data fora
    do mês): incluir o campo na lista congelada de linha convertida.
- `supabase/tests/entitlements/99_duplicate_post.sql` exige que toda coluna de `workflow_posts`
  esteja classificada: incluir `video_orientacao` em "copiadas".
- Sem mudança no histórico de versões do post, em `workflow_events` ou na importação.

## 6. Modelo no código

Em `supabase/functions/_shared/platform-registry.ts` (sem imports, lido por CRM, Hub e edge):

- `VideoOrientacao = 'vertical' | 'horizontal'`.
- `DISPLAY_FORMATS = ['feed', 'carrossel', 'reels', 'video_horizontal', 'stories']`, a ordem do seletor.
- `displayFormat(tipo, orientacao)`: devolve `video_horizontal` só para `reels` + `horizontal`.
  Orientação ausente vale `vertical`.
- `fromDisplayFormat(f)`: devolve `{ tipo, video_orientacao }`.

`CONTENT_FORMATS`, `ContentFormat`, `PLATFORM_DEFS` e `supportsFormat` não mudam. Regra para o
código: **comportamento lê `tipo`; rótulo, ícone, cor, contagem e filtro leem `displayFormat`.**

`video_horizontal` é chave de tela. Ela nunca vai para o banco, para a coluna `tipo` nem para a API.

No CRM, `TIPO_LABELS`, `TIPO_COLORS`, `TIPO_BADGE_COLORS`, `TIPO_ORDER` e `TIPO_ICONS` passam a ser
indexados por `DisplayFormat`. O tsc não acusa quem continuar indexando por `post.tipo`, porque
`reels` segue sendo uma chave válida. Por isso o plano precisa percorrer todos os usos de
`TIPO_*[...]`, e um teste estrutural falha se algum arquivo de tela indexar esses mapas com `.tipo`.

O teste não pega estes pontos, que precisam de mudança e teste próprios:

- filtro: `boardFilters.ts:116`;
- contagens e nome do fluxo: `linhaLogic.ts:55` e `:99-104`, `postLabels.ts:173`,
  `CriarPostsDialog.tsx:102` e `:130`;
- `FormatoPill` (`LinhaTable`, `LinhaCell`, `LinhaPhoneView`, `StepReview`) e `mensagens/PostChip`;
- calendários com mapas próprios: `ClientePostCalendar`, `ClientePostCalendarPhone`, os eventos
  montados em `EntregasTab.tsx:390` e, no Hub, `PostCalendar.tsx`;
- funções que copiam campo a campo e descartariam a coluna mesmo com o select certo:
  `mapClientePostRow` e `mapPostContextRow` (`store/posts.ts`), `PublicacoesPanel.tsx:28` e a escrita
  de itens em `store/linhaEditorial.ts:209`.

Rótulos: "Vídeo vertical" e "Vídeo horizontal"; em inglês, "Vertical video" e "Horizontal video".
Onde `reels` hoje aparece como "Reels" (linha editorial e Post Express), os dois rótulos passam a ser
"Vídeo vertical" e "Vídeo horizontal", para não misturar rede e formato na mesma lista. O resumo da
linha editorial segue a mesma regra. Ícones: `RectangleVertical` e `RectangleHorizontal` do lucide,
com play sobreposto se o lucide não tiver a versão pronta.

`nativeFormatHint` mostra "Vídeo horizontal → Reels" e "Vídeo horizontal → Vídeo TikTok". No destino
Geral mostra só "Vídeo horizontal".

## 7. CRM

**Seletor.** `TipoToggle` mostra cinco opções e devolve `{ tipo, video_orientacao }`, gravados num
único update. Hoje `onFieldChange` grava um campo por chamada (`WorkflowDrawer.tsx:702`,
`StandalonePostDrawer.tsx:437`), e os dois precisam aceitar um patch: em duas chamadas, a orientação
gravada com `tipo` ainda `feed` seria zerada pelo trigger. Trocar entre os dois vídeos mantém reel de teste, colaboradores e destinos. A trava de
post agendado continua igual. `NewAvulsoDialog`, a célula de formato da linha editorial e a visão de
celular ganham a mesma lista.

**Sugestão.** Componente novo na galeria de mídia, acima dos arquivos no fluxo de avisos, no lugar
onde hoje fica a recomendação de 9:16. Aparece quando todas valem:

- `tipo` é `reels` ou `feed`, com exatamente um arquivo, que é vídeo, tem largura e altura e não foi
  perdido;
- o post pode ser editado (não agendado, não publicado, pessoa com permissão);
- o arquivo é claramente horizontal ou vertical, e o formato do post não é o vídeo dessa orientação;
- a pessoa não escolheu "Manter assim" para esse arquivo nesse formato.

Vale para qualquer destino, inclusive só Geral. Orientação do arquivo: largura / altura acima de 1,05
é horizontal, abaixo de 0,95 é vertical, entre os dois não há sugestão.

Texto: "Este vídeo é horizontal (16:9)" e "O post está como Vídeo vertical. Quer mudar o formato?".
O contrário usa os mesmos textos trocados. A proporção só é citada quando está a até 2% de uma
conhecida (16:9, 9:16, 4:5, 3:4, 1,91:1).

- **Mudar para Vídeo horizontal:** grava a orientação. A sugestão some.
- **Ajustar vídeo para 9:16** (16:9 no sentido contrário): abre o ajuste com a proporção do formato
  escolhido marcada. Não aparece em post de Imagem, onde o texto diz "O post está como Imagem".
- **Manter assim:** grava em `localStorage`, na chave `mesaas:video-orientacao-dismissed`, uma lista
  de `postId:<id do vínculo da mídia>:formato` (o id de `post_file_links`, não o do arquivo) com no
  máximo 200 entradas. Outro arquivo ou outro formato volta a sugerir.

A recomendação antiga de 9:16 não aparece com a sugestão visível, nem depois de "Manter assim" para
aquele arquivo e formato, nem em Vídeo horizontal. Nos outros casos continua como hoje: por exemplo,
um 4:5 em Vídeo vertical ou um quadrado, com Instagram entre os destinos. No horizontal que combina, a galeria diz
"No Instagram, este vídeo sai como Reels.", só com Instagram entre os destinos. Os erros de limite
continuam vindo antes e não mudam.

**Ajuste de proporção.** Para um vídeo sozinho fora de Stories, `getPresets` passa a oferecer 9:16,
16:9 (1920 × 1080), 1:1 e 4:5. A proporção inicial é a do formato do post; em
Imagem, 16:9 para arquivo horizontal e 9:16 para os demais. Stories segue só com 9:16,
e carrossel não muda.

**Capa.** A prévia "Reel · 9:16" e "Feed" do editor de miniatura continua, porque o Instagram corta a
capa assim também para vídeo horizontal.

**Post Express.** `detectPostType` continua devolvendo `reels`; a orientação vem do arquivo, e o que
não for claramente horizontal vale vertical. Ela é gravada junto do `tipo` nos dois
caminhos: publicar (`expressPublish.ts:46`) e enviar para aprovação (`ExpressPostPage.tsx:577-581`).

**Filtros e calendários.** O filtro de tipo ganha Vídeo horizontal. Filtros salvos com `reels` passam
a significar só Vídeo vertical. Calendários, contagens e legendas separam os dois. Os selects de post
em `apps/crm/src/store/` (`posts.ts`, `mensagens.ts`, `linhaEditorial.ts` e a busca global) passam a
trazer o campo.

**Criar posts da linha editorial.** A escolha de modelo "por formato" lista Vídeo vertical e Vídeo
horizontal em linhas separadas, só os que existirem na linha.

## 8. Hub, MCP e functions

**Hub.**

- `hub-posts`, `hub-post-references` (pedidos de material) e `hub-linha-editorial` devolvem
  `video_orientacao`. O tipo no Hub é opcional, para uma resposta antiga valer `vertical`.
- `getTipoLabel` recebe também a orientação. Os rótulos da linha editorial seguem o mesmo caminho.
- No diálogo web, a coluna estreita de 9:16 passa a depender do arquivo: um post de um só vídeo
  claramente horizontal usa a coluna larga que Imagem já usa. Isso vale também para post antigo ou
  mantido em "Vídeo vertical".
- O app do Hub já usa a proporção do arquivo. Só os rótulos mudam.

**MCP.** `get_post`, `list_posts`, `create_post` e `update_post` ganham `video_orientacao`
(`vertical` ou `horizontal`). Enviar `horizontal` com `tipo` diferente de `reels` é erro de entrada
com mensagem clara; em `update_post`, vale o `tipo` resultante. Entra no `auditArgs`. Escopos não mudam.

**Publicação.** `instagram-publish*` e `tiktok-publish*` não leem o campo.

## 9. Posts existentes

Todos ficam como `vertical`, inclusive os que já têm arquivo 16:9. Um backfill tocaria
`workflow_posts`, que tem gatilhos em todo UPDATE e mudaria `updated_at` de posts antigos. Um post
antigo editável mostra a sugestão quando for aberto. Um já publicado mantém o rótulo de hoje.

## 10. Testes

- Unidade: `displayFormat` e o inverso; classificação do arquivo (16:9, 9:16, 1:1, 4:5, limites de
  0,95 e 1,05, sem dimensões); presets do ajuste; hint de destino.
- Componente: seletor com cinco opções; sugestão nos dois sentidos e suas três ações; ausência em
  post agendado, carrossel, Stories e vídeo quadrado; dispensa que silencia também o aviso
  antigo e volta com outro arquivo; vídeo em post de Imagem; troca gravada num único update.
- Estrutural: nenhum mapa `TIPO_*` indexado por `.tipo`.
- Hub: rótulos, coluna larga, resposta sem o campo.
- Deno: as três functions `hub-*` e as quatro ferramentas do MCP.
- Entitlements (psql): normalização, grant por coluna, duplicar post e fluxo, converter linha
  editorial e linha convertida congelada.
- Navegador: editor em desktop e celular, claro e escuro; diálogo do Hub com 16:9 e 9:16.

**Portão antes de implementar:** publicar um 16:9 numa conta de teste, no Instagram e no TikTok. É
ação do Eduardo ou feita com a autorização dele. Se uma das redes recusar, a spec volta para revisão.

## 11. Deploy

1. Migration, em staging e produção.
2. `hub-posts`, `hub-post-references` e `hub-linha-editorial` (com `--no-verify-jwt`) e `mcp`, com o
   mesmo flag que já usa. Antes da migration, elas falham ao selecionar a coluna.
3. Merge, só com autorização do Eduardo. O merge publica o frontend, que também seleciona a coluna.

As outras functions que empacotam `platform-registry.ts` não precisam de deploy: a mudança é aditiva.
Rollback: frontend, depois functions. A migration pode ficar.

## 12. Fica a cargo de quem implementar

Nome e divisão dos componentes, forma exata do ícone com play, organização do helper de `localStorage`
e a ordem dos commits.
