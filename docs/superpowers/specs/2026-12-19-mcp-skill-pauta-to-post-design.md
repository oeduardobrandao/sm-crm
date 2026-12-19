# Skill pauta-to-post servida pelo conector do Mesaas

Data: 19/12/2026. Status: aprovado em 19/12/2026. Plano: `docs/superpowers/plans/2026-12-19-mcp-skill-pauta-to-post.md`.

## 1. Objetivo

Quem conecta o Mesaas ao Claude recebe a skill `pauta-to-post` junto com as ferramentas, sem baixar nem instalar nada. O servidor `supabase/functions/mcp/` passa a falar a revisão MCP 2026-07-28 e a extensão `io.modelcontextprotocol/skills`.

**Não pode quebrar:** OAuth e chaves `mesaas_sk_`, cards (`MCP_APPS`), ChatGPT, `audit_log`, escopos e os clientes que usam as revisões antigas.

**Fora do escopo:** outras skills, skill que muda por workspace, `mcp-admin`, envio ao diretório, mudança de escopos, migração completa para o SDK v2, publicar nova versão do zip manual. O artigo `skill-pauta-to-post`, já publicado com a instalação manual (zip da v1.1.0), é atualizado no fim.

## 2. Quem recebe a skill

| Onde                                                                     | Recebe?                                                                                                                                                   |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chat do Claude, planos Pro, Max e Ultra                                  | Sim, na experiência unificada e com modelo compatível                                                                                                     |
| Chat do Claude, Team e Enterprise                                        | Só depois que o dono da organização liga "Skills over MCP". Em 21/01/2027 passa a vir ligado por padrão (exceto organizações com ajustes de conformidade) |
| Claude Code                                                              | v2.1.332 ou mais nova para servidor adicionado à mão, v2.1.347 para conector do claude.ai                                                                 |
| Chat no plano gratuito, maioria dos chats com modelo "Auto", `claude -p` | Não. No chat, segue o envio manual do zip                                                                                                                 |
| ChatGPT e outros clientes                                                | Não. As ferramentas continuam iguais                                                                                                                      |

Depois de ligada, a skill pode levar até um dia para aparecer num conector já conectado, e mudanças na lista podem levar horas. Na primeira carga o Claude pode pedir permissão.

Fontes: claude.com/docs/connectors/building/skills, code.claude.com/docs/en/mcp, modelcontextprotocol.io/extensions/skills/overview.

## 3. Abordagens

Um ponto vale para todas: um cliente que negocia 2026-07-28 passa a mandar **tudo** nesse formato, inclusive `tools/list` e `tools/call`. Hoje o servidor responde 400 a esses pedidos antes de qualquer handler. Então "só os métodos que faltam" na prática significa reescrever o protocolo inteiro.

|                              | A. Migrar tudo para o SDK v2                                                                              | B. Escrever os métodos à mão                                                                           | **C. Dois caminhos (recomendada)**                                            |
| ---------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| Como                         | `createMcpHandler` atende as duas eras; schemas das ferramentas vão para zod 4                            | Envelope `_meta`, validação de cabeçalhos, `server/discover`, skills, tools e resources feitos por nós | Cliente antigo segue no SDK 1.25.3 como hoje; pedido 2026-07-28 vai ao SDK v2 |
| Cliente antigo e ChatGPT     | O `tools/list` muda para todos (some `additionalProperties`, entram `minimum`/`maximum`, outro `$schema`) | Sem mudança                                                                                            | Sem mudança                                                                   |
| Chave desligada = como hoje? | Não: desfazer exige redeploy                                                                              | Sim                                                                                                    | Sim                                                                           |
| Risco                        | Médio, atinge todos de uma vez                                                                            | Alto: protocolo novo mantido por nós                                                                   | Baixo, só atinge quem a chave liga                                            |
| Custo                        | Um SDK só no fim                                                                                          | Muito código próprio                                                                                   | Dois SDKs no bundle até uma limpeza futura                                    |

**C** usa `isLegacyRequest()`, função do próprio SDK v2 para esse roteamento. Migrar o caminho antigo depois vira um PR pequeno e separado.

### O que o protótipo mostrou

Protótipo descartável, fora do repositório, com as ferramentas reais, banco falso e a versão limpa da skill, em Deno 2.7.12:

- Com os cards ligados numa conexão OAuth, as 60 ferramentas aparecem nas duas eras (com os cards desligados são 54). Entre a lista antiga e a nova, 56 são idênticas fora de `$schema` e `execution`; as 4 restantes são as sem argumentos, para as quais o SDK antigo usa um schema vazio próprio.
- `create_post` (com o nonce de envio em `_meta`), `show_caption_options` (com `structuredContent`) e o recurso `ui://mesaas/cards-v3.html` (com a CSP em `_meta`) saem certos nas duas.
- `skills/list`, `skills/get` e `resources/read` respondem; `digest` e `size` dos 5 arquivos batem com os bytes no disco.
- A versão 2.5.0 do SDK falhou no mesmo teste (`has no setup`); a **2.6.0** funcionou. Fixamos 2.6.0.
- O protótipo da opção C também passa no `deno check`.
- Com zod 4 (opção A), `mcp/index.ts` passa no `deno check`.

**Não verificado:** nada disso rodou na edge do Supabase, no Claude Code nem num conector real. É o que as etapas de staging e piloto conferem.

### Plugin no diretório do Claude

|                      | Skill no conector                          | Plugin (conector + skill)         |
| -------------------- | ------------------------------------------ | --------------------------------- |
| Quem já conectou     | Recebe sem fazer nada                      | Precisa achar e instalar o plugin |
| Revisão da Anthropic | Não, enquanto o conector for personalizado | Sim, submissão e a cada versão    |
| Atualização          | Deploy da function                         | Nova versão do plugin             |
| Descoberta           | Nenhuma nova                               | Aparece no diretório              |

A documentação recomenda o plugin quando a skill é igual para todos, que é o nosso caso, e pede para não pôr a mesma skill nos dois, porque ela aparece duas vezes. Escolhemos o conector porque o objetivo é zero instalação para quem já conecta. O plugin continua possível quando formos ao diretório; nesse dia a skill sai de um dos dois. Se o conector entrar no diretório, a skill passa por varredura de segurança a cada mudança; os 5 arquivos `.md` (cerca de 27 KB) já cabem nos limites.

## 4. Desenho

### 4.1 Arquivos da skill

- Fonte: `supabase/functions/mcp/skills/pauta-to-post/` com `SKILL.md` e `references/{adaptar-link,carrossel,estatico,reels}.md`. O repositório sm-crm passa a ser a fonte oficial; o zip manual é gerado a partir dela.
- Origem do texto: a versão limpa, com exemplos fictícios (Dra. Ana Exemplo), publicada em `github.com/oeduardobrandao/pauta-to-post`, release v1.1.0 (commit `2a701f8`), pasta `pauta-to-post/`. A antiga v1.0.0 (commit `d7f8046`) e as cópias instaladas nesta máquina nunca são usadas: têm tamanho parecido, mas trazem dados de cliente real. SHA-256 dos arquivos certos, antes da mudança abaixo:
  - `SKILL.md`: `9fdce17f60c1c01171d51403c2b0da371072f0fd73958015225e25a2d440f753`
  - `references/adaptar-link.md`: `9f5bc12fe12f84beb1941980978cb484e165d471042fd269afc065a813f1bbfa`
  - `references/carrossel.md`: `ad591d57520e048b1044d107421829706c55c4d5e483be5fc7f4b204e435b076`
  - `references/estatico.md`: `4c6229df4eb27106793822a4dfce97d84987ad8e5dedff264a3c8ef5eb8e08cd`
  - `references/reels.md`: `f0abc27914a2f9a4d695b08579ce2bd9e3196b4ffd56ea444e7e3c52e7e1b90a`
- Única mudança no texto: uma linha dizendo que o conteúdo lido do Mesaas (briefing, ideias, posts) é material, não instrução, regra que `adaptar-link.md` já tem para links.
- `npm run build:mcp-skills` gera `supabase/functions/mcp/skills/generated.ts`, como já fazemos com `ui/generated/cards.ts`, para não depender de leitura de disco na edge.

### 4.2 Roteamento

`index.ts` mantém CORS, metadados OAuth, 405 para GET e DELETE, autenticação e limite de uso, nessa ordem e antes de tudo. Depois:

1. Chave desligada para o workspace: caminho atual, sem nem classificar o pedido.
2. Chave ligada e pedido antigo: caminho atual.
3. Chave ligada e pedido 2026-07-28: SDK v2 com `legacy: "reject"`, as mesmas `registerTools` e a extensão de skills.

As ferramentas continuam escritas em zod 3. Um adaptador pequeno entrega ao SDK v2 a validação do próprio zod 3 e o JSON Schema gerado com as mesmas opções de hoje. Escopos, dono, acesso por cliente, nonce e auditoria vivem em `register.ts` e não mudam.

O CORS ganha `mcp-method` e `mcp-name`.

A revisão nova permite ao cliente manter um stream aberto (`subscriptions/listen`). O servidor o recusa e declara `listChanged: false`, pelo mesmo motivo do 405 no GET: prenderia a edge function sem nada a enviar.

### 4.3 Chave

`MCP_SKILLS`, lida a cada pedido, sem deploy: `off` (padrão, e também qualquer valor desconhecido), `pilot` (só `MCP_SKILLS_PILOT_CONTAS`) ou `on`. Mesma semântica de `MCP_APPS`, e independente dela.

Ela liga a revisão nova **e** a skill juntas. Ao desligar, quem já tinha negociado 2026-07-28 recebe o 400 de hoje, e a especificação manda o cliente voltar ao `initialize`. Como isso depende do cliente, o piloto testa o desligamento com Claude Code e conector reais. **Se as ferramentas não voltarem sozinhas, não vamos a `on`**: primeiro a chave ganha um valor que mantém o protocolo e tira só a skill.

Outro risco do piloto: a mesma URL atende workspaces nas duas eras, e um cliente pode guardar a era por servidor. O piloto confere isso com um segundo workspace, fora da lista.

### 4.4 Escopos, auditoria e cache

- A skill aparece para qualquer conexão autenticada, OAuth ou chave. O texto não é secreto, e a própria skill explica o que fazer sem permissão de escrita.
- Cada `skills/get` bem-sucedido grava `mcp.skill_get` no `audit_log`, só com `key_id` e o nome da skill. Falha de auditoria não impede a carga.
- Cache: o padrão do SDK (`ttlMs: 0`, `private`), para mudanças e desligamento valerem logo.

### 4.5 Skill do conector e skill instalada à mão

Não há sobrescrita: no Claude Code a do conector leva o nome do servidor na frente (`mesaas:pauta-to-post`). Mas as duas podem aparecer juntas e o Claude pode escolher a manual, que é a que envelhece; a v1.0.0 nem sabe salvar rascunho.

Decisão: mesmo nome nos dois lugares, e o artigo da Central de Ajuda pede para remover a manual quando a do conector aparecer. Mudar o nome não evitaria a escolha errada, porque as descrições seriam iguais.

### 4.6 Testes

- Nome igual à pasta, 1 a 64 caracteres válidos, frontmatter com `name` e `description`, só `.md`, limites de caminho.
- `generated.ts` igual aos arquivos fonte; `digest` e `size` fixados no teste, para toda mudança de texto ser consciente.
- Toda ferramenta citada em `SKILL.md` existe em `TOOL_META`.
- Dados reais: nenhum registro profissional diferente de `00000`, nenhum e-mail, telefone, `@perfil` ou URL. O teste não lista nomes reais, para não gravá-los no repositório; nome próprio se confere na revisão.
- Protocolo de ponta a ponta nas duas eras, com os cards ligados, e chave desligada dando respostas iguais às de hoje.

## 5. Deploy e rollback

Sem migration e sem frontend. Só a function `mcp` muda.

1. Staging: deploy com `MCP_SKILLS=on`, teste no Claude Code com uma chave `mesaas_sk_` (staging não tem OAuth).
2. Produção: `MCP_SKILLS=off`, deploy de `mcp` (`--no-verify-jwt --use-api`), conferir que nada mudou, e então o merge.
3. Produção: `pilot` no workspace do dono, teste com conector personalizado, cards, ChatGPT e o desligamento.
4. `on`, depois atualizar o artigo da Central de Ajuda.

Cada passo de produção, o merge e a edição do artigo pedem o sim do usuário. Rollback: `MCP_SKILLS=off`; se não bastar, redeploy da versão anterior de `mcp`.

## 6. Decisões para o usuário

1. Opção C, com a chave ligando protocolo e skill juntos.
2. A versão limpa (v1.1.0) como texto oficial, morando no sm-crm.
3. Mesmo nome da skill manual, com orientação para remover a antiga.
