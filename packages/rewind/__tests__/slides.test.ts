import { describe, expect, it } from 'vitest';
import workspace from '../fixtures/workspace.json';
import cliente from '../fixtures/cliente.json';
import thin from '../fixtures/cliente-thin.json';
import { buildHeader, buildSlides, type Slide, type SlideId } from '../src/slides';
import type { RewindSnapshot } from '../src/types';
import { CLIENTE_SLIDES, WORKSPACE_SLIDES } from '../src/types';

const ws = workspace as RewindSnapshot;
const cl = cliente as RewindSnapshot;
const th = thin as RewindSnapshot;

const ids = (slides: Slide[]) => slides.map((s) => s.id);
const byId = (slides: Slide[], id: SlideId) => slides.find((s) => s.id === id);

describe('buildSlides: workspace fixture', () => {
  it('owner sees all 13 screens in order', () => {
    expect(ids(buildSlides(ws, { viewer: 'owner', lang: 'pt' }))).toEqual([...WORKSPACE_SLIDES]);
  });

  it('admin sees team but never portfolio', () => {
    const got = ids(buildSlides(ws, { viewer: 'admin', lang: 'pt' }));
    expect(got).toContain('team');
    expect(got).not.toContain('portfolio');
  });

  it('member sees neither team nor portfolio; client sees nothing', () => {
    const got = ids(buildSlides(ws, { viewer: 'member', lang: 'pt' }));
    expect(got).not.toContain('team');
    expect(got).not.toContain('portfolio');
    expect(buildSlides(ws, { viewer: 'client', lang: 'pt' })).toEqual([]);
  });

  it('computes the comparison lines from the data (361 days covered)', () => {
    const slides = buildSlides(ws, { viewer: 'owner', lang: 'pt' });
    expect(byId(slides, 'posts')).toMatchObject({ big: '1.284', body: 'São 3,6 por dia.' });
    expect(byId(slides, 'views')).toMatchObject({
      big: '18,4 mi',
      body: 'São 51 mil por dia, todos os dias do ano.',
    });
    expect(byId(slides, 'watch')).toMatchObject({
      big: '1.940 h',
      body: 'São 81 dias seguidos de vídeo, sem pausa para o café.',
    });
    expect(byId(slides, 'followers')).toMatchObject({
      big: '+212 mil',
      body: 'Daria para lotar o Maracanã 2,7 vezes.',
    });
    expect(byId(slides, 'approvals')).toMatchObject({
      big: '6h 40',
      note: 'Contado desde junho, quando o histórico de aprovações começou.',
    });
  });

  it('renders in English with en-US numbers', () => {
    const slides = buildSlides(ws, { viewer: 'owner', lang: 'en' });
    expect(byId(slides, 'posts')).toMatchObject({ big: '1,284', body: "That's 3.6 a day." });
    expect(byId(slides, 'views')).toMatchObject({ big: '18.4M' });
    expect(byId(slides, 'approvals')).toMatchObject({
      note: 'Counted since June, when the approval history began.',
    });
  });

  it('summary credits nobody and the export never carries the owner-only client count', () => {
    const summary = byId(buildSlides(ws, { viewer: 'owner', lang: 'pt' }), 'summary');
    expect(summary?.kind).toBe('summary');
    if (summary?.kind !== 'summary') return;
    expect(summary.foot).toBeUndefined();
    expect(summary.stats.map((s) => s.label)).toContain('clientes');
    expect(summary.exportStats.map((s) => s.label)).not.toContain('clientes');
    const exported = JSON.stringify(summary.exportStats);
    for (const c of ws.clients_growth!) expect(exported).not.toContain(c.name);
  });
});

describe('buildSlides: client fixtures', () => {
  it('full client fixture plays all 12 screens', () => {
    expect(ids(buildSlides(cl, { viewer: 'client', lang: 'pt' }))).toEqual([...CLIENTE_SLIDES]);
  });

  it('thin fixture skips followers, watch, gbp and best_time', () => {
    const got = ids(buildSlides(th, { viewer: 'client', lang: 'pt' }));
    for (const id of ['followers', 'watch', 'gbp', 'best_time'] as const)
      expect(got).not.toContain(id);
    expect(got).toEqual([
      'intro',
      'posts',
      'views',
      'top_post',
      'engagement',
      'approvals',
      'persona',
      'summary',
    ]);
  });

  it('thin fixture: since line, rates from since, bars without null months', () => {
    const posts = byId(buildSlides(th, { viewer: 'client', lang: 'pt' }), 'posts');
    expect(posts?.kind).toBe('number');
    if (posts?.kind !== 'number') return;
    // 23 posts over 3 Sep..27 Dec = 116 days -> 1,4 per week
    expect(posts.body).toBe(
      'São 1,4 posts por semana, em média. A maior sequência foi de 6 semanas sem falhar.',
    );
    expect(posts.note).toBe('Contado desde setembro.');
    expect(posts.bars?.map((b) => b.label)).toEqual(['S', 'O', 'N', 'D']);
    const en = byId(buildSlides(th, { viewer: 'client', lang: 'en' }), 'posts');
    expect(en && 'note' in en && en.note).toBe('Counted since September.');
  });

  it('client approvals carry the since line in both languages', () => {
    const pt = byId(buildSlides(cl, { viewer: 'client', lang: 'pt' }), 'approvals');
    const en = byId(buildSlides(cl, { viewer: 'client', lang: 'en' }), 'approvals');
    expect(pt).toMatchObject({ big: '131', note: 'Tempo de resposta contado desde junho.' });
    expect(en).toMatchObject({ note: 'Response time counted since June.' });
  });

  it('client summary credits the agency', () => {
    const summary = byId(buildSlides(cl, { viewer: 'client', lang: 'pt' }), 'summary');
    expect(summary).toMatchObject({
      foot: 'Preparado por Estúdio Aurora',
      title: 'Meu ano nas redes',
    });
  });

  it('best time and top post are worded from the data', () => {
    const slides = buildSlides(cl, { viewer: 'client', lang: 'pt' });
    expect(byId(slides, 'best_time')).toMatchObject({
      eyebrow: 'O seu público está mais ligado na',
      big: 'terça',
      unit: 'às 19h',
    });
    expect(byId(slides, 'top_post')).toMatchObject({
      body: 'Ele foi 39 vezes mais longe do que a média dos seus posts.',
    });
    const en = buildSlides(cl, { viewer: 'client', lang: 'en' });
    expect(byId(en, 'best_time')).toMatchObject({
      eyebrow: 'Your audience is most tuned in on',
      big: 'Tuesdays',
      unit: 'at 7 PM',
    });
  });
});

describe('buildSlides: skip rules', () => {
  it('hidden_slides drops the listed screens and ignores unknown ids', () => {
    const got = ids(
      buildSlides(cl, { viewer: 'client', lang: 'pt', hiddenSlides: ['summary', 'nope', 'gbp'] }),
    );
    expect(got).not.toContain('summary');
    expect(got).not.toContain('gbp');
    expect(got).toHaveLength(CLIENTE_SLIDES.length - 2);
  });

  it('top_post under 2x the average is skipped', () => {
    const s = { ...cl, top_post: { ...cl.top_post!, multiple_of_avg: 1.5 } };
    expect(ids(buildSlides(s, { viewer: 'client', lang: 'pt' }))).not.toContain('top_post');
  });

  it('approvals under 10 is skipped', () => {
    const s = { ...cl, approvals: { ...cl.approvals!, approved: 9 } };
    expect(ids(buildSlides(s, { viewer: 'client', lang: 'pt' }))).not.toContain('approvals');
  });

  it('clients_growth drops non-positive rows and needs 3', () => {
    const s = {
      ...ws,
      clients_growth: [
        { name: 'A', pct: 10 },
        { name: 'B', pct: 0 },
        { name: 'C', pct: -3 },
        { name: 'D', pct: 4 },
      ],
    };
    expect(ids(buildSlides(s, { viewer: 'owner', lang: 'pt' }))).not.toContain('clients_growth');
  });

  it('a single team member skips team', () => {
    const s = { ...ws, team: [{ name: 'Marina', posts: 10 }] };
    expect(ids(buildSlides(s, { viewer: 'owner', lang: 'pt' }))).not.toContain('team');
  });

  it('under 3 summary stats: no summary, ends on the last surviving screen', () => {
    const s: RewindSnapshot = {
      ...cl,
      followers: null,
      views: null,
      watch: null,
      persona: null,
      best_time: null,
      approvals: null,
    };
    const got = ids(buildSlides(s, { viewer: 'client', lang: 'pt' }));
    expect(got).not.toContain('summary');
    expect(got[got.length - 1]).toBe('gbp');
  });

  it('a persona of the other scope is ignored', () => {
    const s: RewindSnapshot = { ...cl, persona: { id: 'maquina_de_reels', traits: [] } };
    expect(ids(buildSlides(s, { viewer: 'client', lang: 'pt' }))).not.toContain('persona');
  });

  it('unknown persona traits are dropped', () => {
    const s: RewindSnapshot = {
      ...cl,
      persona: {
        id: 'educador',
        traits: [
          { key: 'mystery', value: 3 },
          { key: 'week_streak', value: 31 },
        ],
      },
    };
    const persona = byId(buildSlides(s, { viewer: 'client', lang: 'pt' }), 'persona');
    expect(persona).toMatchObject({ traits: ['31 semanas seguidas'] });
  });
});

describe('buildHeader', () => {
  it('names the agency on the client rewind', () => {
    expect(buildHeader(cl, 'pt')).toEqual({
      owner: 'Clínica Vila Verde',
      byline: 'Rewind 2026 · por Estúdio Aurora',
      initials: 'VV',
      logo: null,
      agencyLogo: null,
    });
  });

  it('puts the agency logo on the intro and summary of a client rewind only', () => {
    const url = 'https://x.supabase.co/storage/v1/object/public/avatars/w/logo.png';
    const withLogo = buildSlides(
      { ...cl, subject: { ...cl.subject, agency_logo_url: url } },
      { viewer: 'client', lang: 'pt' },
    );
    const intro = withLogo.find((s) => s.id === 'intro') as { agencyLogo?: string };
    const summary = withLogo.find((s) => s.id === 'summary') as { agencyLogo?: string };
    expect(intro.agencyLogo).toBe(url);
    expect(summary.agencyLogo).toBe(url);
    // Old snapshots (no field) and a non-https value: the name alone.
    for (const snap of [
      cl,
      { ...cl, subject: { ...cl.subject, agency_logo_url: 'http://x/l.png' } },
    ]) {
      const slides = buildSlides(snap, { viewer: 'client', lang: 'pt' });
      expect(slides.some((s) => 'agencyLogo' in s)).toBe(false);
    }
    const agencySlides = buildSlides(
      { ...ws, subject: { ...ws.subject, agency_logo_url: url } },
      { viewer: 'owner', lang: 'pt' },
    );
    expect(agencySlides.some((s) => 'agencyLogo' in s)).toBe(false);
  });

  it('shows the agency logo only on a client rewind with an agency', () => {
    const url = 'https://x.supabase.co/storage/v1/object/public/avatars/w/logo.png';
    expect(
      buildHeader({ ...cl, subject: { ...cl.subject, agency_logo_url: url } }, 'pt').agencyLogo,
    ).toBe(url);
    expect(
      buildHeader({ ...ws, subject: { ...ws.subject, agency_logo_url: url } }, 'pt').agencyLogo,
    ).toBeNull();
    expect(
      buildHeader(
        { ...cl, subject: { ...cl.subject, agency_name: undefined, agency_logo_url: url } },
        'pt',
      ).agencyLogo,
    ).toBeNull();
  });

  it('uses the subject logo only when it is an https URL', () => {
    const withLogo = (url: string | null) =>
      buildHeader({ ...ws, subject: { ...ws.subject, logo_url: url } }, 'pt').logo;
    expect(withLogo('https://x.supabase.co/storage/v1/object/public/avatars/w/logo.png?t=1')).toBe(
      'https://x.supabase.co/storage/v1/object/public/avatars/w/logo.png?t=1',
    );
    expect(withLogo('http://example.com/logo.png')).toBeNull();
    expect(withLogo('javascript:alert(1)')).toBeNull();
    expect(withLogo('not a url')).toBeNull();
    expect(withLogo(null)).toBeNull();
  });
});

describe('copy rules', () => {
  it('no em dash and no emoji in any built string', () => {
    for (const s of [ws, cl, th]) {
      for (const lang of ['pt', 'en'] as const) {
        const text = JSON.stringify(buildSlides(s, { viewer: 'owner', lang }));
        expect(text).not.toMatch(/—/);
        expect(text).not.toMatch(/\p{Extended_Pictographic}/u);
        expect(text).not.toMatch(/\{\{|\b(ws|cl|stat|player)\.[a-z]/);
      }
    }
  });
});
