import { readFileSync } from 'node:fs';
import path from 'node:path';
import postcss from 'postcss';
import { describe, expect, it } from 'vitest';

const root = postcss.parse(readFileSync(path.resolve(__dirname, '../hub-app.css'), 'utf8'));
const rules: postcss.Rule[] = [];
root.walkRules((r) => {
  // Keyframe steps (from/to/50%) are not selectors.
  if (r.parent?.type === 'atrule' && /keyframes$/.test((r.parent as postcss.AtRule).name)) return;
  rules.push(r);
});

describe('hub-app.css', () => {
  it('has rules', () => {
    expect(rules.length).toBeGreaterThan(10);
  });

  it('scopes every selector to html[data-hub-app]', () => {
    for (const r of rules) {
      for (const sel of r.selectors) {
        expect(sel.startsWith('html[data-hub-app]'), sel).toBe(true);
      }
    }
  });

  it('only defines hub-app- classes', () => {
    for (const r of rules) {
      for (const sel of r.selectors) {
        // Only classes of the last compound are "defined"; earlier ones are context (.hub-root, .phone-kit); .hub-card is the web card, restyled in app mode (index.html hardcodes its shadow).
        const last = sel.split(/[\s>+~]+/).pop() ?? '';
        for (const m of last.matchAll(/\.([\w-]+)/g)) {
          // .rb-health is report-blocks content, restyled on the white report sheet (PR 7): its
          // light variables must sit on the element to beat `[data-theme='dark'] .rb-health`.
          const ctx = /^(phone-|hub-root$|hub-card$|rb-health$)/.test(m[1]);
          expect(ctx || m[1].startsWith('hub-app-'), sel).toBe(true);
        }
      }
    }
  });

  it('keeps a screen with no nav bar clear of the status bar', () => {
    const top = rules.find((r) => r.selectors.includes('html[data-hub-app] .hub-app-page--top'));
    const decl = top?.nodes.find(
      (n): n is postcss.Declaration => n.type === 'decl' && n.prop === 'padding-top',
    );
    expect(decl?.value).toContain('env(safe-area-inset-top');
  });

  it('maps the tint for light and dark kit roots', () => {
    const selectors = rules.flatMap((r) => r.selectors);
    expect(selectors).toContain('html[data-hub-app] .phone-kit');
    expect(selectors).toContain("html[data-hub-app][data-theme='dark'] .phone-kit");
    for (const sel of [
      'html[data-hub-app] .phone-kit',
      "html[data-hub-app][data-theme='dark'] .phone-kit",
    ]) {
      const decls = rules
        .filter((r) => r.selectors.includes(sel))
        .flatMap((r) => r.nodes.filter((n): n is postcss.Declaration => n.type === 'decl'));
      for (const prop of ['--phone-ink', '--phone-on-ink', '--phone-accent', '--phone-on-accent']) {
        expect(
          decls.some((d) => d.prop === prop && d.value.includes('--hub-app')),
          `${sel} ${prop}`,
        ).toBe(true);
      }
    }
  });

  // The inherited CRM globals pin #root to overflow-x: hidden, which turns #root into the
  // container sticky bars stick to (it never scrolls; body does), so the nav bar scrolled away.
  it('clips #root instead of hiding its overflow, so the sticky nav bar pins', () => {
    const decls = rules
      .filter((r) => r.selectors.includes('html[data-hub-app] #root'))
      .flatMap((r) => r.nodes.filter((n): n is postcss.Declaration => n.type === 'decl'));
    const clip = decls.find((d) => d.prop === 'overflow-x');
    expect(clip?.value).toBe('clip');
    expect(clip?.important).toBe(true);
    // body stays the scroller: no app rule changes html/body height or overflow.
    for (const r of rules) {
      for (const sel of r.selectors) {
        expect(
          /^html\[data-hub-app\](\s+body)?$/.test(sel) &&
            r.nodes.some((n) => n.type === 'decl' && /^(height|overflow)/.test(n.prop)),
          sel,
        ).toBe(false);
      }
    }
  });

  // On wide screens the conversation sits in the 680px column; the fixed composer must too.
  it('caps the fixed Mensagens composer to the 680px content column', () => {
    const decls = rules
      .filter((r) => r.selectors.includes('html[data-hub-app] .hub-app-composer'))
      .flatMap((r) => r.nodes.filter((n): n is postcss.Declaration => n.type === 'decl'));
    const value = (prop: string) => decls.find((d) => d.prop === prop)?.value;
    expect(value('position')).toBe('fixed');
    expect(value('left')).toBe('0');
    expect(value('right')).toBe('0');
    expect(value('max-width')).toBe('680px');
    expect(value('margin-inline')).toBe('auto');
  });
});
