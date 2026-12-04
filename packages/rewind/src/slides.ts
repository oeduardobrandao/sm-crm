// Turns a RewindSnapshot into the ordered list of slides to play, every string already translated
// and formatted. Pure: no DOM, no React. The skip rules are the spec's ("Skip rules"), with the
// thresholds in constants.ts.
import { safeLogoUrl } from './logo';
import { NAME_MAX_CHARS, REWIND_THRESHOLDS as T } from './constants';
import {
  capitalize,
  clip,
  daysInclusive,
  formatCompact,
  formatDecimal,
  formatDuration,
  formatHour,
  formatInt,
  formatShort,
  formatSigned,
  monthInitial,
  monthName,
  monthOfDate,
  zonedParts,
} from './format';
import { rt, rtList, type RewindLang } from './i18n';
import { CLIENTE_SLIDES, WORKSPACE_SLIDES, type PostTipo, type RewindSnapshot } from './types';

export type SlideId = (typeof WORKSPACE_SLIDES)[number] | (typeof CLIENTE_SLIDES)[number];
export type ThemeName = 'ink' | 'yellow' | 'pink' | 'teal' | 'green' | 'paper';
export type RewindViewer = 'owner' | 'admin' | 'member' | 'client';

export interface Bar {
  label: string;
  value: number;
  highlight: boolean;
}
export interface RankRow {
  label: string;
  value: string;
  /** 0-100, relative to the largest row. */
  pct: number;
  color?: string;
}
export interface Stat {
  value: string;
  label: string;
}

interface Base {
  id: SlideId;
  theme: ThemeName;
}
export interface IntroSlide extends Base {
  kind: 'intro';
  eyebrow: string;
  big: string;
  title: string;
  body: string;
  /** The agency's logo next to its credit in `body` (client rewind, https only). */
  agencyLogo?: string;
}
export interface NumberSlide extends Base {
  kind: 'number';
  tag?: string;
  eyebrow: string;
  big: string;
  unit: string;
  body: string;
  bars?: Bar[];
  note?: string;
}
export interface RankSlide extends Base {
  kind: 'rank';
  tag?: string;
  title: string;
  rows: RankRow[];
  body: string;
  note?: string;
}
export interface TopSlide extends Base {
  kind: 'top';
  title: string;
  tipo: string;
  caption: string;
  stats: Stat[];
  body: string;
  thumbnailUrl?: string;
}
export interface PersonaSlide extends Base {
  kind: 'persona';
  eyebrow: string;
  title: string;
  body: string;
  traits: string[];
}
export interface SummarySlide extends Base {
  kind: 'summary';
  eyebrow: string;
  title: string;
  stats: Stat[];
  /** Agency credit on the client rewind; none on the agency rewind. */
  foot?: string;
  /** The agency's logo next to `foot` (https only); set only with `foot`. */
  agencyLogo?: string;
  /** What the share card may carry (never an audience-restricted number). */
  exportStats: Stat[];
}
export type Slide = IntroSlide | NumberSlide | RankSlide | TopSlide | PersonaSlide | SummarySlide;

export interface BuildOptions {
  hiddenSlides?: readonly string[] | null;
  viewer: RewindViewer;
  lang: RewindLang;
}

/** Theme per slide id, from the approved prototype. */
const WS_THEME: Record<(typeof WORKSPACE_SLIDES)[number], ThemeName> = {
  intro: 'ink',
  posts: 'yellow',
  formats: 'paper',
  views: 'pink',
  watch: 'teal',
  followers: 'green',
  clients_growth: 'ink',
  approvals: 'yellow',
  top_post: 'pink',
  team: 'paper',
  portfolio: 'green',
  persona: 'teal',
  summary: 'ink',
};
const CL_THEME: Record<(typeof CLIENTE_SLIDES)[number], ThemeName> = {
  intro: 'green',
  posts: 'ink',
  followers: 'yellow',
  views: 'pink',
  watch: 'teal',
  top_post: 'paper',
  engagement: 'ink',
  gbp: 'green',
  best_time: 'yellow',
  approvals: 'pink',
  persona: 'teal',
  summary: 'ink',
};

/** Format colours for the formats ranking (prototype). */
export const TIPO_COLOR: Record<PostTipo, string> = {
  reels: '#e1306c',
  carrossel: '#3ecf8e',
  feed: '#eab308',
  stories: '#42c8f5',
};

interface Ctx {
  s: RewindSnapshot;
  lang: RewindLang;
  viewer: RewindViewer;
  /** Days the year covers so far (1 Jan, or `since`, to data_through). */
  yearDays: number;
  name: string;
}

const join = (...parts: (string | false | null | undefined)[]) =>
  parts.filter((p): p is string => Boolean(p)).join(' ');

function sinceLine(ctx: Ctx, since: string | undefined): string | undefined {
  if (!since) return undefined;
  return rt(ctx.lang, 'player.since', { month: monthName(ctx.lang, monthOfDate(since)) });
}

function coveredDays(ctx: Ctx, since: string | undefined): number {
  const start = since ?? `${ctx.s.year}-01-01`;
  return daysInclusive(start, ctx.s.data_through);
}

function bars(ctx: Ctx, values: (number | null)[], highlight: number): Bar[] | undefined {
  const out: Bar[] = [];
  values.forEach((v, i) => {
    if (typeof v === 'number') {
      out.push({ label: monthInitial(ctx.lang, i), value: v, highlight: i === highlight });
    }
  });
  return out.length >= 2 ? out : undefined;
}

function tipoLabel(lang: RewindLang, tipo: string): string {
  return rt(lang, `tipo.${tipo}`);
}

function topTipo(by: Partial<Record<PostTipo, number>>): { tipo: PostTipo; count: number }[] {
  return (Object.entries(by) as [PostTipo, number | undefined][])
    .filter((e): e is [PostTipo, number] => typeof e[1] === 'number' && e[1] > 0)
    .map(([tipo, count]) => ({ tipo, count }))
    .sort((a, b) => b.count - a.count);
}

function pctOfMax(value: number, max: number): number {
  if (!(max > 0)) return 0;
  return Math.max(4, Math.round((value / max) * 100));
}

function ratio(n: number): string {
  return String(Math.max(1, Math.round(n)));
}

/** "38,5" -> "39" from 10 up, one decimal below. */
function multiple(lang: RewindLang, n: number): string {
  return n >= 10 ? formatInt(lang, n) : formatDecimal(lang, n, 1);
}

// ---------------------------------------------------------------------------- slide builders
// Each returns the slide, or null to skip it.

type Builder = (ctx: Ctx) => Slide | null;

const intro: Builder = (ctx) => {
  const { s, lang } = ctx;
  if (s.scope === 'workspace') {
    const active = s.portfolio?.active;
    const body =
      typeof active === 'number' && active > 0
        ? rt(lang, 'ws.intro.bodyClients', { count: active === 1 ? 1 : formatInt(lang, active) })
        : rt(lang, 'ws.intro.body', { year: s.year });
    return {
      kind: 'intro',
      id: 'intro',
      theme: WS_THEME.intro,
      eyebrow: rt(lang, 'ws.intro.eyebrow', { name: ctx.name }),
      big: String(s.year),
      title: rt(lang, 'ws.intro.title'),
      body,
    };
  }
  const agency = s.subject.agency_name;
  return {
    kind: 'intro',
    id: 'intro',
    theme: CL_THEME.intro,
    eyebrow: ctx.name,
    big: String(s.year),
    title: rt(lang, 'cl.intro.title'),
    body: agency
      ? rt(lang, 'cl.intro.bodyAgency', { agency: clip(agency, NAME_MAX_CHARS) })
      : rt(lang, 'cl.intro.body'),
    ...agencyLogoOf(s),
  };
};

const posts: Builder = (ctx) => {
  const p = ctx.s.posts;
  const { lang } = ctx;
  if (!p || !(p.total > 0)) return null;
  const days = coveredDays(ctx, p.since);
  const perDay = p.total / days;
  const theBars = bars(ctx, p.by_month, p.busiest_month);
  const busiestCount = p.by_month[p.busiest_month];
  if (ctx.s.scope === 'workspace') {
    const rate =
      perDay >= T.postsPerDayMin
        ? rt(lang, 'ws.posts.perDay', { n: formatDecimal(lang, perDay, 1) })
        : rt(lang, 'ws.posts.perWeek', { n: formatDecimal(lang, perDay * 7, 1) });
    return {
      kind: 'number',
      id: 'posts',
      theme: WS_THEME.posts,
      eyebrow: rt(lang, 'ws.posts.eyebrow'),
      big: formatInt(lang, p.total),
      unit: rt(lang, 'ws.posts.unit', { count: p.total }),
      body: rate,
      bars: theBars,
      note: join(
        typeof busiestCount === 'number' &&
          rt(lang, 'ws.posts.busiest', {
            month: capitalize(monthName(lang, p.busiest_month)),
            count: formatInt(lang, busiestCount),
          }),
        sinceLine(ctx, p.since),
      ),
    };
  }
  return {
    kind: 'number',
    id: 'posts',
    theme: CL_THEME.posts,
    eyebrow: rt(lang, 'cl.posts.eyebrow'),
    big: formatInt(lang, p.total),
    unit: rt(lang, 'cl.posts.unit', { count: p.total }),
    body: join(
      rt(lang, 'cl.posts.perWeek', { n: formatDecimal(lang, perDay * 7, 1) }),
      p.longest_week_streak >= 2 &&
        rt(lang, 'cl.posts.streak', { count: formatInt(lang, p.longest_week_streak) }),
    ),
    bars: theBars,
    note: sinceLine(ctx, p.since),
  };
};

const formats: Builder = (ctx) => {
  const p = ctx.s.posts;
  const { lang } = ctx;
  if (!p) return null;
  const ranked = topTipo(p.by_tipo);
  if (ranked.length === 0) return null;
  const sum = ranked.reduce((a, r) => a + r.count, 0);
  const [first] = ranked;
  const others = sum - first.count;
  return {
    kind: 'rank',
    id: 'formats',
    theme: WS_THEME.formats,
    title: rt(lang, 'ws.formats.title', { tipo: tipoLabel(lang, first.tipo) }),
    rows: ranked.map((r) => ({
      label: tipoLabel(lang, r.tipo),
      value: `${Math.round((r.count / sum) * 100)}%`,
      pct: pctOfMax(r.count, first.count),
      color: TIPO_COLOR[r.tipo],
    })),
    body: rt(lang, first.count > others ? 'ws.formats.bodyMore' : 'ws.formats.body', {
      count: formatInt(lang, first.count),
      tipos: rt(lang, `tipoPlural.${first.tipo}`),
    }),
    note: sinceLine(ctx, p.since),
  };
};

const views: Builder = (ctx) => {
  const v = ctx.s.views;
  const { lang } = ctx;
  if (!v || !(v.total > 0)) return null;
  if (ctx.s.scope === 'workspace') {
    const perDay = v.total / coveredDays(ctx, ctx.s.posts?.since);
    return {
      kind: 'number',
      id: 'views',
      theme: WS_THEME.views,
      eyebrow: rt(lang, 'ws.views.eyebrow'),
      big: formatCompact(lang, v.total),
      unit: rt(lang, 'ws.views.unit'),
      body: rt(lang, 'ws.views.perDay', { n: formatCompact(lang, perDay) }),
    };
  }
  return {
    kind: 'number',
    id: 'views',
    theme: CL_THEME.views,
    eyebrow: rt(lang, 'cl.views.eyebrow'),
    big: formatCompact(lang, v.total),
    unit: rt(lang, 'cl.views.unit'),
    body: join(
      typeof v.avg_per_post === 'number' &&
        v.avg_per_post > 0 &&
        rt(lang, 'cl.views.avg', { n: formatCompact(lang, v.avg_per_post) }),
      typeof v.best_post_views === 'number' &&
        v.best_post_views > 0 &&
        rt(lang, 'cl.views.best', { n: formatCompact(lang, v.best_post_views) }),
    ),
  };
};

const watch: Builder = (ctx) => {
  const w = ctx.s.watch;
  const { lang } = ctx;
  if (!w || !(w.minutes >= T.watchMinMinutes) || w.sources.length === 0) return null;
  const days = Math.round(w.minutes / 1440);
  const hours = Math.round(w.minutes / 60);
  const both = w.sources.includes('reels') && w.sources.includes('youtube');
  const onlyYoutube = !w.sources.includes('reels');
  if (ctx.s.scope === 'workspace') {
    return {
      kind: 'number',
      id: 'watch',
      theme: WS_THEME.watch,
      eyebrow: rt(
        lang,
        both
          ? 'ws.watch.eyebrowBoth'
          : onlyYoutube
            ? 'ws.watch.eyebrowYoutube'
            : 'ws.watch.eyebrowReels',
      ),
      big: `${formatInt(lang, hours)} h`,
      unit: rt(lang, 'ws.watch.unit'),
      body:
        days >= 1
          ? rt(lang, 'ws.watch.days', { n: formatInt(lang, days), count: days })
          : rt(lang, 'ws.watch.hours', { n: formatInt(lang, hours) }),
      note: sinceLine(ctx, w.since),
    };
  }
  return {
    kind: 'number',
    id: 'watch',
    theme: CL_THEME.watch,
    eyebrow: rt(lang, 'cl.watch.eyebrow'),
    big: formatInt(lang, w.minutes),
    unit: rt(
      lang,
      both ? 'cl.watch.unitBoth' : onlyYoutube ? 'cl.watch.unitYoutube' : 'cl.watch.unitReels',
    ),
    body: join(
      days >= 1
        ? rt(lang, 'cl.watch.days', { n: formatInt(lang, days), count: days })
        : rt(lang, 'cl.watch.hours', { n: formatInt(lang, hours) }),
      days >= 28 && rt(lang, 'cl.watch.month'),
    ),
    note: sinceLine(ctx, w.since),
  };
};

const followers: Builder = (ctx) => {
  const f = ctx.s.followers;
  const { lang, s } = ctx;
  if (!f || !(f.gained > 0)) return null;
  if (s.scope === 'workspace') {
    const times = f.gained / T.stadiumCapacity;
    const perDay = f.gained / coveredDays(ctx, f.since);
    return {
      kind: 'number',
      id: 'followers',
      theme: WS_THEME.followers,
      eyebrow: rt(lang, 'ws.followers.eyebrow'),
      big: formatSigned(lang, f.gained),
      unit: rt(lang, 'ws.followers.unit'),
      body:
        times >= 1
          ? rt(lang, 'ws.followers.stadium', { times: formatDecimal(lang, times, 1) })
          : rt(lang, 'ws.followers.perDay', { n: formatCompact(lang, perDay) }),
      note: sinceLine(ctx, f.since),
    };
  }
  return {
    kind: 'number',
    id: 'followers',
    theme: CL_THEME.followers,
    eyebrow: f.since
      ? rt(lang, 'cl.followers.eyebrowSince', {
          month: monthName(lang, monthOfDate(f.since)),
          start: formatInt(lang, f.start),
        })
      : rt(lang, 'cl.followers.eyebrow', { start: formatInt(lang, f.start) }),
    big: formatInt(lang, f.end),
    unit: rt(lang, 'cl.followers.unit', {
      pct: formatDecimal(lang, f.pct, f.pct >= 10 ? 0 : 1),
      year: s.year,
    }),
    body: join(
      rt(lang, 'cl.followers.gained', { n: formatInt(lang, f.gained), count: f.gained }),
      rt(lang, 'cl.followers.best', { month: capitalize(monthName(lang, f.best_month)) }),
    ),
    bars: bars(ctx, f.by_month, f.best_month),
    note: sinceLine(ctx, f.since),
  };
};

const clientsGrowth: Builder = (ctx) => {
  const rows = (ctx.s.clients_growth ?? []).filter((r) => r.pct > 0).slice(0, 5);
  const { lang, s } = ctx;
  if (rows.length < T.clientsGrowthMinRows) return null;
  const max = Math.max(...rows.map((r) => r.pct));
  const since = s.followers?.since;
  return {
    kind: 'rank',
    id: 'clients_growth',
    theme: WS_THEME.clients_growth,
    title: rt(lang, 'ws.growth.title'),
    rows: rows.map((r) => ({
      label: clip(r.name, 28),
      value: `+${formatDecimal(lang, r.pct, r.pct >= 10 ? 0 : 1)}%`,
      pct: pctOfMax(r.pct, max),
    })),
    body: rt(lang, 'ws.growth.body', {
      from: monthName(lang, since ? monthOfDate(since) : 0),
      to: monthName(lang, monthOfDate(s.data_through)),
    }),
  };
};

const approvals: Builder = (ctx) => {
  const a = ctx.s.approvals;
  const { lang, s } = ctx;
  if (!a || !(a.approved >= T.approvalsMinApproved)) return null;
  if (s.scope === 'workspace') {
    const hasMedian = typeof a.median_minutes === 'number' && a.median_minutes > 0;
    return {
      kind: 'number',
      id: 'approvals',
      theme: WS_THEME.approvals,
      eyebrow: rt(lang, hasMedian ? 'ws.approvals.eyebrow' : 'ws.approvals.eyebrowCount'),
      big: hasMedian ? formatDuration(lang, a.median_minutes!) : formatInt(lang, a.approved),
      unit: rt(lang, hasMedian ? 'ws.approvals.unit' : 'ws.approvals.unitCount'),
      body: join(
        typeof a.first_pass_pct === 'number' &&
          rt(lang, 'ws.approvals.firstPass', { pct: formatInt(lang, a.first_pass_pct) }),
        typeof a.fastest_minutes === 'number' &&
          rt(lang, 'ws.approvals.fastest', { duration: formatDuration(lang, a.fastest_minutes) }),
      ),
      note: a.since
        ? rt(lang, 'ws.approvals.since', { month: monthName(lang, monthOfDate(a.since)) })
        : undefined,
    };
  }
  return {
    kind: 'number',
    id: 'approvals',
    theme: CL_THEME.approvals,
    eyebrow: rt(lang, 'cl.approvals.eyebrow'),
    big: formatInt(lang, a.approved),
    unit: rt(lang, 'cl.approvals.unit', { count: a.approved }),
    body: join(
      typeof a.first_pass_pct === 'number' &&
        rt(lang, 'cl.approvals.firstPass', { pct: formatInt(lang, a.first_pass_pct) }),
      typeof a.median_minutes === 'number' &&
        rt(lang, 'cl.approvals.median', { duration: formatDuration(lang, a.median_minutes) }),
      typeof a.favourite_hour === 'number' &&
        rt(lang, 'cl.approvals.hour', { hour: formatHour(lang, a.favourite_hour) }),
    ),
    note: a.since
      ? rt(lang, 'cl.approvals.since', { month: monthName(lang, monthOfDate(a.since)) })
      : undefined,
  };
};

const topPost: Builder = (ctx) => {
  const p = ctx.s.top_post;
  const { lang, s } = ctx;
  if (!p || !(p.views > 0)) return null;
  const avg = s.views?.avg_per_post;
  const mult =
    typeof p.multiple_of_avg === 'number'
      ? p.multiple_of_avg
      : typeof avg === 'number' && avg > 0
        ? p.views / avg
        : null;
  if (mult === null || mult < T.topPostMinMultiple) return null;
  const title = clip(p.title, 80);
  const stats: Stat[] = [
    { value: formatShort(lang, p.views), label: rt(lang, 'stat.views') },
    { value: formatShort(lang, p.likes), label: rt(lang, 'stat.likes') },
    { value: formatShort(lang, p.saves), label: rt(lang, 'stat.saves') },
  ];
  const thumb =
    p.thumbnail_url && /^https:\/\//i.test(p.thumbnail_url) ? p.thumbnail_url : undefined;
  if (s.scope === 'workspace') {
    const when = zonedParts(p.posted_at);
    return {
      kind: 'top',
      id: 'top_post',
      theme: WS_THEME.top_post,
      title: rt(lang, 'ws.top.title'),
      tipo: tipoLabel(lang, p.tipo),
      caption: p.cliente_name
        ? rt(lang, 'ws.top.caption', { cliente: clip(p.cliente_name, 32), title })
        : title,
      stats,
      body: rt(lang, 'topBody', {
        weekday: rtList(lang, 'weekdayIn', when.weekday),
        month: monthName(lang, when.month),
        hour: formatHour(lang, when.hour),
      }),
      thumbnailUrl: thumb,
    };
  }
  return {
    kind: 'top',
    id: 'top_post',
    theme: CL_THEME.top_post,
    title: rt(lang, 'cl.top.title'),
    tipo: tipoLabel(lang, p.tipo),
    caption: title,
    stats,
    body: rt(lang, 'cl.top.multiple', { n: multiple(lang, mult) }),
    thumbnailUrl: thumb,
  };
};

const team: Builder = (ctx) => {
  const rows = (ctx.s.team ?? []).filter((m) => m.posts > 0).sort((a, b) => b.posts - a.posts);
  const { lang } = ctx;
  if (ctx.viewer !== 'owner' && ctx.viewer !== 'admin') return null;
  if (rows.length < T.teamMinMembers) return null;
  const top = rows.slice(0, 5);
  const max = top[0].posts;
  const leader = top[0];
  return {
    kind: 'rank',
    id: 'team',
    theme: WS_THEME.team,
    tag: rt(lang, 'player.tagTeam'),
    title: rt(lang, 'ws.team.title'),
    rows: top.map((m) => ({
      label: clip(m.name, 24),
      value: rt(lang, 'ws.team.posts', { count: m.posts === 1 ? 1 : formatInt(lang, m.posts) }),
      pct: pctOfMax(m.posts, max),
    })),
    body: join(
      rt(lang, 'ws.team.body'),
      typeof leader.on_time_pct === 'number' &&
        rt(lang, 'ws.team.onTime', {
          name: clip(leader.name, 24),
          pct: formatInt(lang, leader.on_time_pct),
        }),
    ),
  };
};

const portfolio: Builder = (ctx) => {
  const p = ctx.s.portfolio;
  const { lang, s } = ctx;
  if (ctx.viewer !== 'owner' || !p || !(p.active > 0)) return null;
  return {
    kind: 'number',
    id: 'portfolio',
    theme: WS_THEME.portfolio,
    tag: rt(lang, 'player.tagOwner'),
    eyebrow: rt(lang, p.new_in_year > 0 ? 'ws.portfolio.eyebrowGrew' : 'ws.portfolio.eyebrow'),
    big: formatInt(lang, p.active),
    unit: rt(lang, 'ws.portfolio.unit', { count: p.active }),
    body: join(
      p.new_in_year > 0 &&
        rt(lang, 'ws.portfolio.new', {
          count: p.new_in_year === 1 ? 1 : formatInt(lang, p.new_in_year),
          year: s.year,
        }),
      p.over_6_months > 0 &&
        rt(lang, 'ws.portfolio.loyal', {
          over: formatInt(lang, p.over_6_months),
          active: formatInt(lang, p.active),
        }),
    ),
  };
};

const engagement: Builder = (ctx) => {
  const e = ctx.s.engagement;
  const { lang } = ctx;
  if (!e) return null;
  const rows = (
    [
      ['likes', e.likes],
      ['saves', e.saves],
      ['shares', e.shares],
      ['comments', e.comments],
    ] as const
  )
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1]);
  if (rows.length === 0) return null;
  const max = rows[0][1];
  const body =
    e.likes > 0 && e.saves > 0
      ? rt(lang, 'cl.engagement.savesRatio', { n: ratio(e.likes / e.saves) })
      : e.likes > 0 && e.comments > 0
        ? rt(lang, 'cl.engagement.commentsRatio', { n: ratio(e.likes / e.comments) })
        : rt(lang, 'cl.engagement.body');
  return {
    kind: 'rank',
    id: 'engagement',
    theme: CL_THEME.engagement,
    title: rt(lang, 'cl.engagement.title'),
    rows: rows.map(([key, v]) => ({
      label: rt(lang, `cl.engagement.${key}`),
      value: formatShort(lang, v),
      pct: pctOfMax(v, max),
    })),
    body,
  };
};

const gbp: Builder = (ctx) => {
  const g = ctx.s.gbp;
  const { lang } = ctx;
  if (!g || !(g.direction_requests > 0 || g.calls > 0)) return null;
  const byDirections = g.direction_requests > 0;
  const main = byDirections ? g.direction_requests : g.calls;
  const rating =
    typeof g.rating === 'number'
      ? typeof g.new_reviews === 'number' && g.new_reviews > 0
        ? rt(lang, 'cl.gbp.ratingReviews', {
            rating: formatDecimal(lang, g.rating, 1),
            count: g.new_reviews === 1 ? 1 : formatInt(lang, g.new_reviews),
          })
        : rt(lang, 'cl.gbp.rating', { rating: formatDecimal(lang, g.rating, 1) })
      : null;
  return {
    kind: 'number',
    id: 'gbp',
    theme: CL_THEME.gbp,
    eyebrow: rt(lang, byDirections ? 'cl.gbp.eyebrow' : 'cl.gbp.eyebrowCalls'),
    big: formatInt(lang, main),
    unit: rt(lang, 'cl.gbp.unit', { count: main }),
    body: join(
      byDirections &&
        g.calls > 0 &&
        rt(lang, 'cl.gbp.calls', { n: formatInt(lang, g.calls), count: g.calls }),
      rating,
    ),
    note: sinceLine(ctx, g.since),
  };
};

const bestTime: Builder = (ctx) => {
  const b = ctx.s.best_time;
  const { lang } = ctx;
  if (!b || !(b.lift > T.bestTimeMinLift)) return null;
  return {
    kind: 'number',
    id: 'best_time',
    theme: CL_THEME.best_time,
    eyebrow: rt(lang, 'cl.bestTime.eyebrow', {
      prep: lang === 'pt' ? rtList(lang, 'weekdayOn', b.weekday).split(' ')[0] : 'on',
    }),
    big:
      lang === 'pt'
        ? rtList(lang, 'weekday', b.weekday)
        : rtList(lang, 'weekdayOn', b.weekday).replace(/^on /, ''),
    unit: rt(lang, 'cl.bestTime.unit', { hour: formatHour(lang, b.hour) }),
    body: rt(lang, 'cl.bestTime.body', { n: formatDecimal(lang, b.lift, 1) }),
  };
};

function traitText(ctx: Ctx, key: string, value: number | string): string | null {
  const { lang } = ctx;
  switch (key) {
    case 'saves_per_like':
    case 'comments_per_like':
    case 'shares_per_like':
      return typeof value === 'number' && value > 0
        ? rt(lang, `trait.${key}`, { n: ratio(1 / value) })
        : null;
    case 'top_tipo':
      return typeof value === 'string' && value in TIPO_COLOR
        ? rt(lang, 'trait.top_tipo', { tipo: tipoLabel(lang, value) })
        : null;
    case 'week_streak':
      return typeof value === 'number' && value >= 2
        ? rt(lang, 'trait.week_streak', { count: formatInt(lang, value) })
        : null;
    case 'video_share_pct':
    case 'carrossel_share_pct':
      return typeof value === 'number'
        ? rt(lang, `trait.${key}`, { n: formatInt(lang, value) })
        : null;
    case 'approval_median_minutes':
      return typeof value === 'number' && value > 0
        ? rt(lang, 'trait.approval_median_minutes', { duration: formatDuration(lang, value) })
        : null;
    default:
      return null;
  }
}

const PERSONA_SCOPE: Record<string, 'workspace' | 'cliente'> = {
  educador: 'cliente',
  conversador: 'cliente',
  viral: 'cliente',
  constante: 'cliente',
  maquina_de_reels: 'workspace',
  carrossel_lovers: 'workspace',
  ritmo_constante: 'workspace',
  aprovacao_relampago: 'workspace',
};

const persona: Builder = (ctx) => {
  const p = ctx.s.persona;
  const { lang, s } = ctx;
  if (!p || PERSONA_SCOPE[p.id] !== s.scope) return null;
  const ns = s.scope === 'workspace' ? 'ws' : 'cl';
  return {
    kind: 'persona',
    id: 'persona',
    theme: s.scope === 'workspace' ? WS_THEME.persona : CL_THEME.persona,
    eyebrow: rt(lang, `${ns}.persona.eyebrow`, { year: s.year }),
    title: rt(lang, `${ns}.persona.${p.id}.title`),
    body: rt(lang, `${ns}.persona.${p.id}.body`),
    traits: p.traits
      .map((tr) => traitText(ctx, tr.key, tr.value))
      .filter((x): x is string => Boolean(x))
      .slice(0, 3),
  };
};

/** Summary stats, from the slides that survived, in the prototype's order. */
function summaryStats(ctx: Ctx, kept: Set<SlideId>): { all: Stat[]; exportable: Stat[] } {
  const { s, lang } = ctx;
  const out: (Stat & { restricted?: boolean })[] = [];
  const has = (id: SlideId) => kept.has(id);
  if (has('posts') && s.posts) {
    out.push({ value: formatInt(lang, s.posts.total), label: rt(lang, 'stat.posts') });
  }
  if (s.scope === 'workspace') {
    if (has('views') && s.views) {
      out.push({ value: formatCompact(lang, s.views.total), label: rt(lang, 'stat.views') });
    }
    if (has('followers') && s.followers) {
      out.push({
        value: formatSigned(lang, s.followers.gained),
        label: rt(lang, 'stat.followersGained'),
      });
    }
    if (has('watch') && s.watch) {
      out.push({
        value: `${formatInt(lang, Math.round(s.watch.minutes / 60))} h`,
        label: rt(lang, 'stat.watchWorkspace'),
      });
    }
    if (has('portfolio') && s.portfolio) {
      out.push({
        value: formatInt(lang, s.portfolio.active),
        label: rt(lang, 'stat.clients'),
        restricted: true,
      });
    }
    if (has('formats') && s.posts) {
      const [first] = topTipo(s.posts.by_tipo);
      if (first) out.push({ value: tipoLabel(lang, first.tipo), label: rt(lang, 'stat.format') });
    }
    if (has('approvals') && s.approvals && typeof s.approvals.first_pass_pct === 'number') {
      out.push({
        value: `${formatInt(lang, s.approvals.first_pass_pct)}%`,
        label: rt(lang, 'stat.firstPass'),
      });
    }
  } else {
    if (has('followers') && s.followers) {
      out.push({
        value: `+${formatDecimal(lang, s.followers.pct, s.followers.pct >= 10 ? 0 : 1)}%`,
        label: rt(lang, 'stat.followersPct'),
      });
    }
    if (has('views') && s.views) {
      out.push({ value: formatCompact(lang, s.views.total), label: rt(lang, 'stat.views') });
    }
    if (has('watch') && s.watch) {
      const onlyReels = s.watch.sources.length === 1 && s.watch.sources[0] === 'reels';
      out.push({
        value: `${formatInt(lang, s.watch.minutes)} min`,
        label: rt(lang, onlyReels ? 'stat.watchReels' : 'stat.watchVideo'),
      });
    }
    if (has('persona') && s.persona) {
      out.push({
        value: rt(lang, `cl.persona.${s.persona.id}.title`),
        label: rt(lang, 'stat.persona'),
      });
    }
    if (has('best_time') && s.best_time) {
      out.push({
        value: rt(lang, 'stat.bestTimeValue', {
          weekday: rtList(lang, 'weekday', s.best_time.weekday).toLocaleLowerCase(lang),
          hour: formatHour(lang, s.best_time.hour),
        }),
        label: rt(lang, 'stat.bestTime'),
      });
    }
    if (has('approvals') && s.approvals) {
      out.push({ value: formatInt(lang, s.approvals.approved), label: rt(lang, 'stat.approved') });
    }
  }
  const all = out.slice(0, T.summaryMaxStats);
  const strip = (x: Stat & { restricted?: boolean }): Stat => ({ value: x.value, label: x.label });
  return {
    all: all.map(strip),
    exportable: out
      .filter((x) => !x.restricted)
      .slice(0, T.summaryMaxStats)
      .map(strip),
  };
}

const BUILDERS: Record<SlideId, Builder> = {
  intro,
  posts,
  formats,
  views,
  watch,
  followers,
  clients_growth: clientsGrowth,
  approvals,
  top_post: topPost,
  team,
  portfolio,
  persona,
  summary: () => null, // built last, from what survived
  engagement,
  gbp,
  best_time: bestTime,
};

export function buildSlides(snapshot: RewindSnapshot, opts: BuildOptions): Slide[] {
  const { lang, viewer } = opts;
  const hidden = new Set(opts.hiddenSlides ?? []);
  const order = snapshot.scope === 'workspace' ? WORKSPACE_SLIDES : CLIENTE_SLIDES;
  // The agency rewind is never shown to a client (decision 5); the builder refuses rather than
  // leak the agency's numbers if a caller wires it wrong.
  if (snapshot.scope === 'workspace' && viewer === 'client') return [];
  const ctx: Ctx = {
    s: snapshot,
    lang,
    viewer,
    yearDays: daysInclusive(`${snapshot.year}-01-01`, snapshot.data_through),
    name: clip(snapshot.subject.name, NAME_MAX_CHARS),
  };
  const slides: Slide[] = [];
  for (const id of order) {
    if (id === 'summary' || hidden.has(id)) continue;
    const slide = BUILDERS[id](ctx);
    if (slide) slides.push(slide);
  }
  if (!hidden.has('summary')) {
    const kept = new Set(slides.map((s) => s.id));
    const { all, exportable } = summaryStats(ctx, kept);
    if (all.length >= T.summaryMinStats) {
      const agency = snapshot.subject.agency_name;
      slides.push({
        kind: 'summary',
        id: 'summary',
        theme: snapshot.scope === 'workspace' ? WS_THEME.summary : CL_THEME.summary,
        eyebrow: rt(lang, 'summaryEyebrow', { name: ctx.name, year: snapshot.year }),
        title: rt(lang, snapshot.scope === 'workspace' ? 'ws.summary.title' : 'cl.summary.title'),
        stats: all,
        foot:
          snapshot.scope === 'cliente' && agency
            ? rt(lang, 'cl.summary.foot', { agency: clip(agency, NAME_MAX_CHARS) })
            : undefined,
        ...agencyLogoOf(snapshot),
        exportStats: exportable,
      });
    }
  }
  return slides;
}

/** The agency's logo, only where a client rewind credits the agency by name. */
function agencyLogoOf(s: RewindSnapshot): { agencyLogo?: string } {
  if (s.scope !== 'cliente' || !s.subject.agency_name) return {};
  const url = safeLogoUrl(s.subject.agency_logo_url);
  return url ? { agencyLogo: url } : {};
}

export function buildHeader(
  snapshot: RewindSnapshot,
  lang: RewindLang,
): {
  owner: string;
  byline: string;
  initials: string;
  logo: string | null;
  agencyLogo: string | null;
} {
  const agency = snapshot.subject.agency_name;
  const byline =
    snapshot.scope === 'workspace'
      ? rt(lang, 'header.bylineWorkspace', { year: snapshot.year })
      : agency
        ? rt(lang, 'header.bylineCliente', { year: snapshot.year, agency: clip(agency, 32) })
        : rt(lang, 'header.bylineClienteNoAgency', { year: snapshot.year });
  const initials = [...(snapshot.subject.initials || snapshot.subject.name || '?')]
    .slice(0, 2)
    .join('')
    .toLocaleUpperCase();
  return {
    owner: clip(snapshot.subject.name, 36),
    byline,
    initials,
    logo: safeLogoUrl(snapshot.subject.logo_url),
    // The agency's mark next to "por <agência>" on a client rewind (its own avatar is the client).
    agencyLogo: agencyLogoOf(snapshot).agencyLogo ?? null,
  };
}

/** Every slide id this scope can show, in order (the CRM review screen lists them). */
export function slideOrder(scope: RewindSnapshot['scope']): readonly SlideId[] {
  return scope === 'workspace' ? WORKSPACE_SLIDES : CLIENTE_SLIDES;
}
