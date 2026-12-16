// A post whose flow was archived is out of the Hub, unless it is a real publication
// (scheduled, published or failed to publish): archiving is how the agency drops a
// flow, and a draft or pending approval left in it would otherwise stay on the client's
// portal as "Em produção" or "Aguardando aprovação" with no way to remove it short of
// deleting the post. Archiving only writes `workflows.status`; the posts keep theirs.
// Moving posts out of a flow ("Arquivar o fluxo de origem") changes their workflow_id
// first, so moved posts are never hidden by this rule. Avulso posts (no flow) never are.

export const PUBLICATION_STATUSES: ReadonlySet<string> = new Set([
  "agendado",
  "postado",
  "falha_publicacao",
]);

/** `workflowStatus` is the post's flow status, or null/undefined for an avulso post. */
export function isHiddenByArchivedFlow(
  postStatus: string,
  workflowStatus: string | null | undefined,
): boolean {
  return workflowStatus === "arquivado" && !PUBLICATION_STATUSES.has(postStatus);
}
