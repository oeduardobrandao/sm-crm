# Skill do conector (`pauta-to-post`): runbook

Spec: `docs/superpowers/specs/2026-12-19-mcp-skill-pauta-to-post-design.md`. Plano:
`docs/superpowers/plans/2026-12-19-mcp-skill-pauta-to-post.md`.

Sem migration e sem frontend: só a function `mcp` muda. Deploy, `secrets set`, merge e edição do artigo
da Central de Ajuda pedem, cada um, o sim do dono.

| Ambiente | Project ref            |
| -------- | ---------------------- |
| Produção | `skjzpekeqefvlojenfsw` |
| Staging  | `wlyzhyfondykzpsiqsce` |

## A chave

`MCP_SKILLS` é lida a cada pedido, então mudar não precisa de deploy. Liga a revisão 2026-07-28 do MCP
**e** a skill, juntas.

| Valor                                     | Efeito                                                                      |
| ----------------------------------------- | --------------------------------------------------------------------------- |
| ausente, `off` ou qualquer valor estranho | Servidor como antes. Pedido 2026-07-28 recebe 400 e o cliente cai na antiga |
| `pilot`                                   | Só os `conta_id` de `MCP_SKILLS_PILOT_CONTAS` (separados por vírgula)       |
| `on`                                      | Todos os workspaces                                                         |

Com a chave ligada, cada pedido grava no log `[mcp] era: legacy` ou `[mcp] era: modern`. Cada carga da
skill grava `mcp.skill_get` no `audit_log`.

**Rollback:** `MCP_SKILLS=off` (na hora, sem deploy). Se não bastar, redeploy da versão anterior de `mcp`.

## 1. Staging

Staging não tem OAuth: o teste é com uma chave `mesaas_sk_`, que o dono digita no próprio Claude Code e
nunca cola no chat.

```bash
npx supabase secrets set MCP_SKILLS=on --project-ref wlyzhyfondykzpsiqsce
npx supabase functions deploy mcp --project-ref wlyzhyfondykzpsiqsce --no-verify-jwt --use-api
git checkout deno.lock supabase/functions/deno.lock && npm ci
```

Use o Claude Code 2.1.332 ou mais novo, interativo (`claude -p` não carrega skill de conector). Antes,
desligue as cópias antigas da skill na máquina de teste, para não testar a errada.

- [ ] `/mcp`: **Protocol** mostra 2026-07-28 e existe **View skills**.
- [ ] `/<servidor>:pauta-to-post` carrega; um carrossel para um cliente de teste vira rascunho.
- [ ] Com a sessão aberta, `MCP_SKILLS=off`: as ferramentas voltam a funcionar sem reconectar.

## 2. Produção, desligada, e merge

```bash
npx supabase secrets set MCP_SKILLS=off --project-ref skjzpekeqefvlojenfsw
npx supabase functions deploy mcp --project-ref skjzpekeqefvlojenfsw --no-verify-jwt --use-api
```

- [ ] `list_clients` funciona no Claude e no ChatGPT.
- [ ] Merge logo em seguida: um deploy de `mcp` feito da `main` antiga desfaz esta versão.

## 3. Piloto

```bash
npx supabase secrets set MCP_SKILLS=pilot MCP_SKILLS_PILOT_CONTAS=<conta_id> --project-ref skjzpekeqefvlojenfsw
```

- [ ] Conector personalizado no Claude (plano pago): a skill aparece (pode levar um dia), carrega e
      salva rascunho. `mcp.skill_get` está no `audit_log`.
- [ ] Cards num post descartável: prévia, salvar, enviar. Repita a Check A de
      `docs/mcp-apps-rollout.md` (o modelo não vê o nonce).
- [ ] ChatGPT: ferramentas e cards como antes.
- [ ] No mesmo app do Claude, um segundo workspace **fora** do piloto continua funcionando. A URL é a
      mesma e o cliente pode guardar a revisão por servidor. Se falhar, pare: não há piloto por workspace.
- [ ] **Desligamento:** de `pilot` para `off` com o conector em uso. Se as ferramentas não voltarem sem
      reconectar, pare: a chave precisa de um valor que mantenha o protocolo e tire só a skill (spec §4.3).
      Já visto em teste local (19/12/2026): o cliente oficial `@modelcontextprotocol/client` 2.6.0 **não**
      volta sozinho na sessão aberta, só ao reconectar. Falta saber o que Claude Code e o conector fazem.

## 4. Todos

```bash
npx supabase secrets set MCP_SKILLS=on --project-ref skjzpekeqefvlojenfsw
```

Depois, atualize o artigo `skill-pauta-to-post` da Central de Ajuda (já publicado: a edição aparece na hora).

## Mudar a skill

1. Edite os `.md` em `supabase/functions/mcp/skills/pauta-to-post/`. Nunca coloque dado de cliente real.
2. `npm run build:mcp-skills` e commit do `generated.ts`.
3. Atualize `PINNED` em `supabase/functions/__tests__/mcp-skill-files_test.ts` com os valores que o teste mostrar.
4. Redeploy de `mcp`.
5. Publique a mesma versão no repositório da instalação manual, para as duas não divergirem.
