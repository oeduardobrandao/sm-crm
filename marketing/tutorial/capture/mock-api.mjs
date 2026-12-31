// A fake Supabase for captures that touch one screen: the CRM runs against
// VITE_SUPABASE_URL=http://mock.mesaas.test and every request to it is answered here,
// so nothing reaches staging or production. Anything not listed is an empty list.
const API = 'http://mock.mesaas.test';
export const IDS = {
  user: '11111111-1111-4111-8111-111111111111',
  conta: '22222222-2222-4222-8222-222222222222',
};
const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
const DAY = 1440;

export const CLIENTES = [
  { id: 1, nome: 'Aurora Café', sigla: 'AC', cor: '#c2410c' },
  { id: 2, nome: 'Vitta Pilates', sigla: 'VP', cor: '#0f766e' },
  { id: 3, nome: 'Casa Lume', sigla: 'CL', cor: '#7c3aed' },
].map((c, i) => ({ status: 'ativo', plano: null, conta_id: IDS.conta, created_at: ago(DAY * (60 + i)), foto_url: null, ...c }));

const auto = (n, o) => ({
  id: `a1000000-0000-4000-8000-00000000000${n}`,
  conta_id: IDS.conta, client_id: 1, ig_media_id: null, media_permalink: null, media_caption: null,
  workflow_post_id: null, target_unlinked_at: null, pending_post_deleted_at: null, trigger_kind: 'comment',
  story_media_ids: null, story_expires_at: null, keywords: [], dm_buttons: [], dm_media: null, dm_subtitle: null,
  public_reply: null, public_replies: [], ativo: true, dms_sent_count: 0, last_triggered_at: null,
  created_at: ago(DAY * 30), updated_at: ago(DAY), ...o,
});
export const OLD = auto(1, {
  name: 'Cardápio completo', keywords: ['cardápio', 'menu'], dms_sent_count: 128, last_triggered_at: ago(35),
  dm_message: 'Oi! Aqui está o nosso cardápio completo:', dm_buttons: [{ title: 'Ver cardápio', url: 'https://auroracafe.exemplo/cardapio' }],
});

const FEATURES = [
  'instagram', 'instagram_ai', 'analytics_reports', 'best_times', 'audience_demographics', 'hub_portal', 'leads', 'financial',
  'contracts', 'ideas', 'workflow_gantt', 'workflow_recurrence', 'csv_import', 'custom_properties', 'post_scheduling',
  'auto_sync_cron', 'post_tagging', 'brand_customization', 'mcp', 'tiktok', 'mensagens', 'instagram_automation',
  'briefing_audio', 'agenda', 'multiplatform', 'crm_vidro', 'instagram_story_automation',
];

// `extra(route, url)` may answer a request first (return true when it did).
export function createMock({ extra } = {}) {
  const db = { automations: [], sends: [], contacts: [], counts: [], unknown: new Set() };
  const user = {
    id: IDS.user, aud: 'authenticated', role: 'authenticated', email: 'camila@estudionorte.exemplo',
    email_confirmed_at: ago(DAY * 90), created_at: ago(DAY * 90), app_metadata: { provider: 'email' },
    user_metadata: { nome: 'Camila Rocha' }, identities: [],
  };
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 86400;
  const session = {
    access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: IDS.user, exp, role: 'authenticated' })}.mock`,
    refresh_token: 'mock', token_type: 'bearer', expires_in: 86400, expires_at: exp, user,
  };
  const workspace = {
    id: IDS.conta, name: 'Estúdio Norte', nome: 'Estúdio Norte', language: 'pt', logo_url: null, plan_id: 'pro', plan_source: 'stripe',
    subscription_status: 'active', trial_offer_seen_at: ago(DAY * 80), hub_enabled: true, billing_currency: 'brl',
    created_at: ago(DAY * 90),
  };
  const member = {
    id: 1, user_id: IDS.user, workspace_id: IDS.conta, role: 'owner', role_id: null, can_see_financials: true, client_scope: 'todos',
    client_scope_rev: 0, workspace_roles: null, workspace_member_clientes: [], joined_at: ago(DAY * 90), workspaces: workspace,
    profiles: { id: IDS.user, nome: 'Camila Rocha', avatar_url: null, created_at: ago(DAY * 90) },
  };
  const tables = {
    profiles: () => [{ id: IDS.user, nome: 'Camila Rocha', empresa: 'Estúdio Norte', role: 'owner', conta_id: IDS.conta, active_workspace_id: IDS.conta, avatar_url: null, onboarding_complete: true, created_at: ago(DAY * 90) }],
    workspace_members: () => [member],
    workspaces: () => [workspace],
    clientes_v: () => CLIENTES,
    clientes: () => CLIENTES,
    instagram_accounts: () => CLIENTES.map((c) => ({
      id: `b000000${c.id}`, client_id: c.id, username: ['auroracafe', 'vittapilates', 'casalume'][c.id - 1], authorization_status: 'active',
      token_expires_at: ago(-DAY * 50), comments_subscribed_at: ago(DAY * 40), messages_subscribed_at: ago(DAY * 2), profile_picture_url: null,
      permissions: ['instagram_business_basic', 'instagram_business_content_publish', 'instagram_business_manage_comments', 'instagram_business_manage_messages', 'instagram_business_manage_insights'],
    })),
    instagram_comment_automations: () => db.automations,
    instagram_automation_sends: (q) => db.sends.filter((r) => `eq.${r.automation_id}` === q.get('automation_id')),
    instagram_automation_contacts: () => db.contacts,
  };
  const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };

  async function handle(route) {
    const req = route.request();
    const u = new URL(req.url());
    const json = (body, status = 200, headers = {}) =>
      route.fulfill({ status, headers: { ...CORS, 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const p = u.pathname;
    if (p.startsWith('/auth/v1/user')) return json(user);
    if (p.startsWith('/auth/v1/')) return json(session);
    if (p === '/functions/v1/workspace-limits')
      return json({ plan_name: 'Pro', limits: {}, features: Object.fromEntries(FEATURES.map((f) => [`feature_${f}`, true])) });
    if (p.startsWith('/functions/v1/')) { db.unknown.add(p); return json({}); }
    if (p.startsWith('/rest/v1/rpc/')) {
      const fn = p.split('/').pop();
      if (fn === 'instagram_automation_contact_counts') return json(db.counts);
      if (fn === 'list_instagram_automation_contacts') {
        const a = JSON.parse(req.postData() || '{}');
        const rows = db.contacts.filter((c) => (!a.p_origin || c.origins.includes(a.p_origin)) && (!a.p_automation_id || c.automation_id === a.p_automation_id));
        return json(rows.map((r) => ({ ...r, total_count: rows.length })));
      }
      if (fn === 'reverse_trial_offer') return json({ eligible: false });
      db.unknown.add(p);
      return json(null);
    }
    const t = p.replace('/rest/v1/', '');
    const single = (req.headers().accept || '').includes('pgrst.object');
    if (t === 'instagram_comment_automations' && req.method() === 'POST') {
      const row = auto(9, { ...JSON.parse(req.postData()), created_at: ago(0), updated_at: ago(0) });
      db.automations.push(row);
      return json(row, 201);
    }
    if (t === 'instagram_comment_automations' && req.method() === 'PATCH') {
      const row = db.automations.find((a) => `eq.${a.id}` === u.searchParams.get('id'));
      if (!row) return json({ message: 'no row' }, 404);
      Object.assign(row, JSON.parse(req.postData()));
      return json(row);
    }
    if (req.method() !== 'GET' && req.method() !== 'HEAD') { db.unknown.add(`${req.method()} ${p}`); return json(single ? {} : []); }
    if (!tables[t]) db.unknown.add(p);
    let rows = tables[t] ? tables[t](u.searchParams) : [];
    const from = Number(u.searchParams.get('offset') || (req.headers().range || '0').split('-')[0] || 0);
    const total = rows.length;
    if (from) rows = rows.slice(from);
    if (single) return rows[0] ? json(rows[0]) : json({ code: 'PGRST116', message: 'no rows', details: '0 rows' }, 406);
    return json(rows, 200, { 'content-range': `0-${Math.max(0, rows.length - 1)}/${total}` });
  }

  async function install(ctx) {
    await ctx.route('**/*', async (route) => {
      const url = route.request().url();
      if (extra && (await extra(route, new URL(url)))) return;
      if (url.startsWith(API)) return handle(route);
      if (/^(http:\/\/localhost|data:|blob:)/.test(url)) return route.continue();
      db.unknown.add(`blocked ${new URL(url).host}`);
      return route.abort();
    });
    await ctx.addInitScript(([s, conta, uid]) => {
      try {
        localStorage.setItem('sb-mock-auth-token', JSON.stringify(s));
        for (const k of [`entregas_explainer_dismissed_${conta}`, `entregas_tour_done_${conta}`]) localStorage.setItem(k, 'true');
        for (const k of [`trial_nudge_dismissed_${conta}`, `whatsapp_support_dismissed_${conta}`]) localStorage.setItem(k, new Date().toISOString());
        localStorage.setItem(`automacoes_tour_seen:${conta}`, '1');
        localStorage.setItem(`automacoes_checklist_dismissed:${conta}`, '1');
        localStorage.setItem(`vidro-intro:${uid}`, '1');
        const at = new Date().toISOString();
        localStorage.setItem('consent_v1', JSON.stringify({ analytics: false, support: false, marketing: false, decidedAt: at, basis: 'choice' }));
        localStorage.setItem(`guia_v1_${conta}`, JSON.stringify({ pagesSeen: [], pagesDone: [], trailsCompleted: [], autoOpenedAt: at, dismissedAt: at, concludedAt: at }));
        localStorage.setItem('sidebar-pinned', '1');
        localStorage.setItem('theme', 'light');
      } catch {}
    }, [session, IDS.conta, IDS.user]);
  }
  return { db, install, ago, auto };
}
