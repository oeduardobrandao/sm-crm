import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getIntlLocale } from '@mesaas/i18n';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type { StoryInsight } from '../../../services/analytics';

// "Detalhamento por story": every column carries a shape, not just a number.
// Reach gets a bar, retention is tinted against the period median (fixed
// thresholds painted every story green), forward/back/exits are one 100% bar
// of the story's impressions, and replies get dots next to the count.

type SortCol = 'posted_at' | 'reach' | 'impressions' | 'retention_rate' | 'navigation' | 'replies';

const COLUMNS: SortCol[] = [
  'posted_at',
  'reach',
  'impressions',
  'retention_rate',
  'navigation',
  'replies',
];

// Categorical slots that read on both the light and the dark card.
const NAV_COLORS = {
  forward: '#3987e5',
  back: '#1baf7a',
  exits: '#eb6834',
  rest: 'var(--surface-2)',
} as const;

const MAX_REPLY_DOTS = 10;

// Collapsed, the table lists only the 7 days ending at the newest story of
// the period (not at today, so a past month still opens with its last week).
const RECENT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

function formatNumber(n: number): string {
  return (n || 0).toLocaleString(getIntlLocale());
}

function formatPct(ratio: number): string {
  return `${(ratio * 100).toLocaleString(getIntlLocale(), {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })}%`;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function share(part: number, story: StoryInsight): number {
  return story.impressions > 0 ? Math.min(1, Math.max(0, part / story.impressions)) : 0;
}

function sortValue(story: StoryInsight, col: SortCol): number {
  switch (col) {
    case 'posted_at':
      return new Date(story.posted_at).getTime();
    case 'navigation':
      return share(story.exits, story);
    default:
      return story[col];
  }
}

export function StoryBreakdownTable({ stories }: { stories: StoryInsight[] }) {
  const { t } = useTranslation('analyticsAccount');
  const [sort, setSort] = useState<{ col: SortCol; dir: 'asc' | 'desc' }>({
    col: 'posted_at',
    dir: 'desc',
  });

  const [expanded, setExpanded] = useState(false);

  const sorted = useMemo(() => {
    const sign = sort.dir === 'asc' ? 1 : -1;
    return [...stories].sort((a, b) => (sortValue(a, sort.col) - sortValue(b, sort.col)) * sign);
  }, [stories, sort]);

  const recentIds = useMemo(() => {
    const times = stories.map((s) => new Date(s.posted_at).getTime());
    const cutoff = Math.max(...times) - RECENT_WINDOW_MS;
    return new Set(stories.filter((_, i) => times[i] >= cutoff).map((s) => s.instagram_media_id));
  }, [stories]);

  const hiddenCount = stories.length - recentIds.size;
  const visible =
    expanded || hiddenCount === 0
      ? sorted
      : sorted.filter((s) => recentIds.has(s.instagram_media_id));

  const stats = useMemo(() => {
    const rets = stories.map((s) => s.retention_rate);
    const med = {
      reach: median(stories.map((s) => s.reach)),
      impressions: median(stories.map((s) => s.impressions)),
      retention: median(rets),
      replies: median(stories.map((s) => s.replies)),
    };
    // The story farthest from the median gets the strongest tint on its side.
    const spread = Math.max(med.retention - Math.min(...rets), Math.max(...rets) - med.retention);
    return { med, spread, maxReach: Math.max(...stories.map((s) => s.reach), 1) };
  }, [stories]);

  const handleSort = (col: SortCol) => {
    setSort((s) => ({ col, dir: s.col === col ? (s.dir === 'asc' ? 'desc' : 'asc') : 'desc' }));
  };

  const retentionStyle = (r: number) => {
    const pos = stats.spread > 0 ? (r - stats.med.retention) / stats.spread : 0;
    if (Math.abs(pos) < 0.05) {
      return { color: 'var(--text-main)', backgroundColor: 'var(--surface-1)' };
    }
    const tone = pos > 0 ? 'var(--success)' : 'var(--danger)';
    const alpha = Math.round(Math.abs(pos) * 18) + 6;
    return {
      // Mixing with the text color darkens the hue on light and lightens it
      // on dark, so the chip text clears contrast in both themes.
      color: `color-mix(in srgb, ${tone} 65%, var(--text-main))`,
      backgroundColor: `color-mix(in srgb, ${tone} ${alpha}%, transparent)`,
    };
  };

  return (
    <div style={{ overflowX: 'auto' }}>
      <div
        className="flex flex-wrap items-center gap-x-4 gap-y-1 mb-2 text-xs"
        style={{ color: 'var(--text-muted)', minWidth: 720 }}
      >
        {(
          [
            ['forward', 'taps_forward'],
            ['back', 'taps_back'],
            ['exits', 'exits'],
            ['rest', 'no_tap'],
          ] as const
        ).map(([key, label]) => (
          <span key={key} className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="inline-block h-2.5 w-2.5 rounded-[3px]"
              style={{ backgroundColor: NAV_COLORS[key] }}
            />
            {t(`stories.col.${label}`)}
          </span>
        ))}
        <span className="ml-auto">{t('stories.navigationHint')}</span>
      </div>
      <table className="w-full text-sm tabular-nums" style={{ minWidth: 720 }}>
        <thead>
          <tr style={{ borderBottom: '1px solid var(--border-color)' }}>
            {COLUMNS.map((col) => (
              <th
                key={col}
                className={`${col === 'posted_at' ? 'text-left' : 'text-right'} py-2 px-2 font-medium whitespace-nowrap`}
                style={{ color: 'var(--text-muted)' }}
                aria-sort={
                  sort.col === col ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'
                }
              >
                <button
                  type="button"
                  onClick={() => handleSort(col)}
                  className="font-medium"
                  style={{ cursor: 'pointer', color: 'inherit' }}
                >
                  {t(`stories.col.${col}`)}
                  {sort.col === col && (sort.dir === 'asc' ? ' ↑' : ' ↓')}
                </button>
              </th>
            ))}
          </tr>
          <tr
            className="text-xs"
            style={{
              borderBottom: '1px solid var(--border-color)',
              backgroundColor: 'var(--surface-hover)',
              color: 'var(--text-muted)',
            }}
          >
            <th scope="row" className="text-left py-1.5 px-2 font-medium">
              {t('stories.median')}
            </th>
            {/* Right padding = reach bar track + gap, so the value lines up with the row numbers. */}
            <td className="text-right py-1.5 pl-2 pr-[100px]">
              {formatNumber(Math.round(stats.med.reach))}
            </td>
            <td className="text-right py-1.5 px-2">
              {formatNumber(Math.round(stats.med.impressions))}
            </td>
            <td className="text-right py-1.5 px-2">{formatPct(stats.med.retention)}</td>
            <td />
            <td className="text-right py-1.5 px-2">
              {stats.med.replies.toLocaleString(getIntlLocale())}
            </td>
          </tr>
        </thead>
        <tbody>
          {visible.map((story) => {
            const fwd = share(story.taps_forward, story);
            const back = share(story.taps_back, story);
            const exits = share(story.exits, story);
            const rest = Math.max(0, 1 - fwd - back - exits);
            const navLabel = t('stories.navigationLabel', {
              forward: story.taps_forward,
              back: story.taps_back,
              exits: story.exits,
              exitRate: formatPct(exits),
            });
            const dots = Math.min(story.replies, MAX_REPLY_DOTS);
            return (
              <tr
                key={story.instagram_media_id}
                style={{ borderBottom: '1px solid var(--border-color)' }}
              >
                <td className="py-2 px-2 whitespace-nowrap" style={{ color: 'var(--text-main)' }}>
                  {new Date(story.posted_at).toLocaleDateString(getIntlLocale(), {
                    day: '2-digit',
                    month: 'short',
                  })}
                </td>
                <td className="py-2 px-2" style={{ color: 'var(--text-main)' }}>
                  <div className="flex items-center justify-end gap-2">
                    <span className={story.reach === stats.maxReach ? 'font-semibold' : undefined}>
                      {formatNumber(story.reach)}
                    </span>
                    <span aria-hidden="true" className="flex w-[84px] shrink-0">
                      <span
                        className="block h-2 rounded-r"
                        style={{
                          width: `${(story.reach / stats.maxReach) * 100}%`,
                          minWidth: story.reach > 0 ? 2 : 0,
                          backgroundColor: NAV_COLORS.forward,
                        }}
                      />
                    </span>
                  </div>
                </td>
                <td className="text-right py-2 px-2" style={{ color: 'var(--text-muted)' }}>
                  {formatNumber(story.impressions)}
                </td>
                <td className="text-right py-2 px-2">
                  <span
                    className="inline-block min-w-[56px] text-center px-2 py-0.5 rounded-md text-xs font-medium"
                    style={retentionStyle(story.retention_rate)}
                  >
                    {formatPct(story.retention_rate)}
                  </span>
                </td>
                <td className="py-2 px-2">
                  <div
                    role="img"
                    aria-label={navLabel}
                    title={navLabel}
                    className="ml-auto flex h-2.5 w-[150px] gap-[2px] overflow-hidden rounded-[3px]"
                  >
                    {(
                      [
                        [fwd, NAV_COLORS.forward],
                        [back, NAV_COLORS.back],
                        [exits, NAV_COLORS.exits],
                        [rest, NAV_COLORS.rest],
                      ] as const
                    ).map(([w, c], i) =>
                      w > 0 ? (
                        <span
                          key={i}
                          className="block h-full"
                          style={{ width: `${w * 100}%`, backgroundColor: c }}
                        />
                      ) : null,
                    )}
                  </div>
                </td>
                <td className="py-2 px-2">
                  <div
                    className="flex items-center justify-end gap-2"
                    style={{ color: story.replies ? 'var(--text-main)' : 'var(--text-light)' }}
                  >
                    {dots > 0 && (
                      <span aria-hidden="true" className="flex flex-wrap justify-end gap-[3px]">
                        {Array.from({ length: dots }, (_, i) => (
                          <span
                            key={i}
                            className="block h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: NAV_COLORS.back }}
                          />
                        ))}
                      </span>
                    )}
                    <span className="min-w-[1.5ch] text-right">{story.replies}</span>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {hiddenCount > 0 && (
        <div className="flex justify-center pt-3">
          <button
            type="button"
            onClick={() => setExpanded((e) => !e)}
            aria-expanded={expanded}
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium"
            style={{ color: 'var(--text-main)', border: '1px solid var(--border-color)' }}
          >
            {expanded ? t('stories.showLess') : t('stories.showMore', { count: hiddenCount })}
            {expanded ? (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        </div>
      )}
    </div>
  );
}
