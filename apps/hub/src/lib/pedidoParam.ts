/**
 * The post id in a `?pedido=<postId>` query (the open material request), or null. One parse for
 * the route model, `useMaterialPedido` and the app's Aprovações page. Pure: no React, no api.
 * `search` takes the query string with or without the leading `?`.
 */
export function parsePedido(search: string): number | null {
  const raw = new URLSearchParams(search).get('pedido');
  if (raw === null) return null;
  const id = parseInt(raw, 10);
  return isNaN(id) ? null : id;
}
