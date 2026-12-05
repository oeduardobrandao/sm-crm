import type { WorkspaceEvent } from '../lib/api';

interface EventMeta {
  label: string;
  icon: string;
}

const ACTION_MAP: Record<string, EventMeta> = {
  'client-create': { label: 'Cliente criado', icon: 'UserPlus' },
  'accept-invite': { label: 'Convite aceito', icon: 'UserCheck' },
  'admin-create-invite': { label: 'Convite enviado', icon: 'Mail' },
  'admin-resend-invite': { label: 'Convite reenviado', icon: 'MailCheck' },
  'admin-cancel-invite': { label: 'Convite cancelado', icon: 'MailX' },
  'instagram-link': { label: 'Instagram conectado', icon: 'Link' },
  'tiktok-link': { label: 'TikTok conectado', icon: 'Link' },
  'google-connect': { label: 'Google conectado', icon: 'Link' },
  'gmn-link': { label: 'Unidades do Google Meu Negócio vinculadas', icon: 'Link' },
  'youtube-unlink': { label: 'YouTube desconectado', icon: 'Unplug' },
  'post-postado': { label: 'Post publicado', icon: 'Send' },
  'post-agendado': { label: 'Post agendado', icon: 'Clock' },
  'post-falha_publicacao': { label: 'Publicacao falhou', icon: 'AlertTriangle' },
  'update-role': { label: 'Cargo alterado', icon: 'Shield' },
  'remove-user': { label: 'Membro removido', icon: 'UserMinus' },
  'mcp.key.create': { label: 'API key criada', icon: 'Key' },
  'mcp.key.revoke': { label: 'API key revogada', icon: 'KeyRound' },
  'mcp.oauth.grant': { label: 'OAuth conectado', icon: 'Plug' },
  'mcp.oauth.revoke': { label: 'OAuth revogado', icon: 'Unplug' },
  import_commit_batch: { label: 'Importacao concluida', icon: 'Upload' },
  import_undo: { label: 'Importacao desfeita', icon: 'Undo2' },
  instagram_connected_by_client: { label: 'Instagram conectado (cliente)', icon: 'Link' },
  'popup-seen': { label: 'Popup visualizado', icon: 'Eye' },
  'popup-closed': { label: 'Popup fechado', icon: 'X' },
  'popup-cta': { label: 'Popup: clique no botão', icon: 'MousePointerClick' },
  'popup-ack': { label: 'Popup confirmado', icon: 'CheckCheck' },
  rewind_generated: { label: 'Rewind gerado', icon: 'Sparkles' },
  rewind_opened: { label: 'Rewind aberto', icon: 'Play' },
  rewind_published: { label: 'Rewind publicado no Hub', icon: 'Send' },
  rewind_unpublished: { label: 'Rewind retirado do Hub', icon: 'Undo2' },
};

/** Ações gravadas pelo trigger audit_popup_interaction (uma por PopupAction do CRM). */
export const POPUP_ACTIONS = ['popup-seen', 'popup-closed', 'popup-cta', 'popup-ack'];

/** Ações gravadas pela function `rewind` (gerar, abrir no CRM, publicar e retirar do Hub). */
export const REWIND_ACTIONS = [
  'rewind_generated',
  'rewind_opened',
  'rewind_published',
  'rewind_unpublished',
];

export function eventMeta(action: string): EventMeta {
  return ACTION_MAP[action] ?? { label: action.replace(/[-_.]/g, ' '), icon: 'Activity' };
}

export function eventDescription(event: WorkspaceEvent): string {
  const meta = event.metadata as Record<string, unknown> | null;
  if (!meta) return '';

  switch (event.action) {
    case 'client-create':
      return (meta.nome as string) ?? '';
    case 'post-postado':
    case 'post-agendado':
    case 'post-falha_publicacao':
      return meta.actor_name ? `por ${meta.actor_name}` : '';
    case 'update-role':
    case 'remove-user':
      return event.resource_id ?? '';
    case 'popup-seen':
    case 'popup-closed':
    case 'popup-cta':
    case 'popup-ack':
      return (meta.title as string) ?? '';
    case 'rewind_generated':
    case 'rewind_opened':
    case 'rewind_published':
    case 'rewind_unpublished':
      return rewindDescription(meta);
    default:
      return '';
  }
}

/** "Agência · 2026" ou "Cliente: Nome · 2026"; linhas antigas de publicação não trazem escopo nem nome. */
function rewindDescription(meta: Record<string, unknown>): string {
  const nome = typeof meta.cliente_nome === 'string' ? meta.cliente_nome : '';
  const isClient = meta.scope === 'cliente' || meta.cliente_id != null;
  const subject = isClient ? (nome ? `Cliente: ${nome}` : 'Cliente') : 'Agência';
  const year = typeof meta.year === 'number' ? ` · ${meta.year}` : '';
  return `${subject}${year}`;
}

export const FILTERABLE_TYPES = [
  { value: 'client-create', label: 'Cliente criado' },
  { value: 'accept-invite', label: 'Convite aceito' },
  { value: 'admin-create-invite', label: 'Convite enviado' },
  { value: 'instagram-link', label: 'Instagram conectado' },
  { value: 'tiktok-link', label: 'TikTok conectado' },
  { value: 'post-postado', label: 'Post publicado' },
  { value: 'post-agendado', label: 'Post agendado' },
  { value: 'update-role', label: 'Cargo alterado' },
  { value: 'remove-user', label: 'Membro removido' },
  { value: 'popups', label: 'Interações com popups' },
  { value: 'rewind', label: 'Rewind' },
] as const;

/** Ações do audit_log que uma opção do filtro cobre (grupos como 'popups' cobrem várias). */
export function filterActions(value: string): string[] {
  if (value === 'popups') return POPUP_ACTIONS;
  if (value === 'rewind') return REWIND_ACTIONS;
  return [value];
}
