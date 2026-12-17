import { assertEquals } from "./assert.ts";
import { isHiddenByArchivedFlow } from "../_shared/hub-archived-flow.ts";

Deno.test("isHiddenByArchivedFlow: archived flow hides everything but publications", () => {
  for (const s of ["rascunho", "revisao_interna", "aprovado_interno", "enviado_cliente", "aprovado_cliente", "correcao_cliente"]) {
    assertEquals(isHiddenByArchivedFlow(s, "arquivado"), true, s);
  }
  for (const s of ["agendado", "postado", "falha_publicacao"]) {
    assertEquals(isHiddenByArchivedFlow(s, "arquivado"), false, s);
  }
});

Deno.test("isHiddenByArchivedFlow: active, concluded and avulso posts are never hidden", () => {
  for (const flow of ["ativo", "concluido", null, undefined]) {
    assertEquals(isHiddenByArchivedFlow("enviado_cliente", flow), false, String(flow));
  }
});
