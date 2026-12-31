// The tutorial film as a pure function of time.
//
// Stills of the real app (captured by capture/*.mjs at 1440x810 CSS, DPR 2)
// sit inside a browser window. A story (story/*.js) is written against the
// Film builder below; it lays out tracks (base shots, typing crops, camera,
// cursor, captions, highlights, full-screen cards, sfx cues). __render(t)
// evaluates every track at t and only touches styles, so any frame can be
// rendered in any order.
(function () {
  const { clamp, lerp, prog, E, S } = M;
  const W = 1920;
  const H = 1080;
  const VW = 1440;
  const VH = 810;
  const BAR = 40; // browser bar height, capture px
  const WH = VH + BAR;
  const BASE = Math.min((W - 150) / VW, (H - 64) / WH); // window fit at zoom 1
  const HOME = { x: VW / 2, y: WH / 2, z: 1 }; // camera: win-local point at stage centre
  const ease = E.inOutCubic;
  const soft = M.bezier(0.45, 0, 0.2, 1);

  // ------------------------------------------------------------ builder
  const film = {
    T: 0,
    base: [], // {t, key, fade}
    typing: [], // {t0, t1, key, cps}
    cam: [], // {t0, t1, to:{x,y,z}}
    cur: [], // {t0, t1, to:{x,y}}
    curVis: [], // {t, on}
    clicks: [], // {t, at}: `at` is where the cursor was when it clicked (capture px)
    caps: [], // {t0, t1, html, pos, kind}
    hls: [], // {t0, t1, rect, pad, spot, label}
    cards: [], // {t0, t1, kind, data}
    sprites: [], // {t0, t1, key, clip, from, to}
    cues: [],
    chapters: [], // {n, title, t0, t1}
  };

  const shotOf = (key) => {
    const [ch, id] = key.split('/');
    const m = window.SHOTS[ch];
    if (!m || !m.shots[id]) throw new Error(`no shot ${key}`);
    return { ch, id, ...m.shots[id] };
  };
  const currentBaseKey = (t) => {
    let k = null;
    for (const b of film.base) if (b.t <= t + 1e-6) k = b.key;
    return k;
  };
  // 'rect' -> rect of the current base shot; 'ch/shot:rect' -> explicit.
  function R(ref, t = film.T) {
    if (typeof ref === 'object') return ref.w !== undefined ? ref : { x: ref.x, y: ref.y, w: 0, h: 0 };
    let key = currentBaseKey(t);
    let name = ref;
    if (ref.includes(':')) [key, name] = ref.split(':');
    const s = shotOf(key);
    const r = s.rects && s.rects[name];
    if (!r) throw new Error(`no rect ${name} in ${key}`);
    return r;
  }
  const center = (r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

  const F = {
    get T() {
      return film.T;
    },
    at(t) {
      film.T = t;
      return F;
    },
    wait(d) {
      film.T += d;
      return F;
    },
    cue(kind, extra = {}, t = film.T) {
      film.cues.push({ t, kind, ...extra });
      return F;
    },
    shot(key, { fade = 0.3 } = {}) {
      shotOf(key);
      film.base.push({ t: film.T, key, fade });
      return F;
    },
    // Types with the crops captured by typeShots(); stays on screen until the next shot.
    type(key, { cps = 13, hold = 0.25 } = {}) {
      const s = shotOf(key);
      const n = s.text ? [...s.text].length : s.frames.length - 1;
      const dur = n / cps;
      film.typing.push({ t0: film.T, t1: film.T + dur, key, cps });
      for (let i = 0; i < n; i++) film.cues.push({ t: film.T + i / cps, kind: 'key' });
      film.T += dur + hold;
      return F;
    },
    // Camera: 'home' | rect ref (fits it) | {x,y,z}
    cam(target, { dur = 1.1, z, pad = 60, maxZ = 1.55, wait = false } = {}) {
      let to;
      if (target === 'home') to = { ...HOME };
      else if (typeof target === 'object' && target.z !== undefined) to = target;
      else {
        const r = R(target);
        const fitZ = Math.min((W * 0.8) / ((r.w + 2 * pad) * BASE), (H * 0.72) / ((r.h + 2 * pad) * BASE));
        const c = center(r);
        to = { x: c.x, y: c.y + BAR, z: z ?? clamp(fitZ, 1, maxZ) };
      }
      film.cam.push({ t0: film.T, t1: film.T + dur, to });
      if (wait) film.T += dur;
      return F;
    },
    cursor(on, { t = film.T } = {}) {
      // A repeated state would restart the fade and blink the cursor, and so would an
      // on/off pair at the same instant: the second one cancels the first.
      const v = film.curVis;
      const last = v[v.length - 1];
      if (last && Math.abs(last.t - t) < 1e-6 && last.on !== on) {
        v.pop();
        return F;
      }
      if (last ? last.on === on : !on) return F;
      v.push({ t, on });
      return F;
    },
    // Cursor glides to a rect (centre, or offset {dx,dy} in capture px).
    move(ref, { dur, dx = 0, dy = 0 } = {}) {
      const r = R(ref);
      const to = { x: r.x + r.w / 2 + dx, y: r.y + r.h / 2 + dy };
      const from = cursorAt(film.T);
      const dist = Math.hypot(to.x - from.x, to.y - from.y);
      const d = dur ?? clamp(0.42 + dist / 1400, 0.45, 1.1);
      film.cur.push({ t0: film.T, t1: film.T + d, to });
      film.T += d;
      return F;
    },
    click({ after = 0.25 } = {}) {
      film.clicks.push({ t: film.T, at: cursorAt(film.T) });
      film.cues.push({ t: film.T, kind: 'click' });
      film.T += after;
      return F;
    },
    cap(html, dur, { pos = 'bottom', kind = 'step', wait = false } = {}) {
      film.caps.push({ t0: film.T, t1: film.T + dur, html, pos, kind });
      if (wait) film.T += dur;
      return F;
    },
    hl(ref, dur, { pad = 6, spot = false, label = null, labelPos = 'top', radius = 10 } = {}) {
      // A block running past the bottom of the screenshot gets a ring that closes at the edge.
      const r = { ...R(ref) };
      if (r.y + r.h + pad > VH - 3) r.h = Math.max(8, VH - 3 - pad - r.y);
      film.hls.push({ t0: film.T, t1: film.T + dur, rect: r, pad, spot, label, labelPos, radius });
      return F;
    },
    // Moves a crop of a shot across the screen (drag and drop).
    sprite(key, clipRef, toRef, dur) {
      const clip = R(clipRef);
      const to = R(toRef);
      film.sprites.push({ t0: film.T, t1: film.T + dur, key, clip, to });
      return F;
    },
    card(kind, data, dur) {
      film.cards.push({ t0: film.T, t1: film.T + dur, kind, data });
      film.cues.push({ t: film.T, kind: 'whoosh' });
      film.T += dur;
      return F;
    },
    chapter(n, title, fn) {
      const c = { n, title, t0: film.T };
      film.chapters.push(c);
      fn(F);
      c.t1 = film.T;
      return F;
    },
    R,
  };
  window.Film = F;

  // ------------------------------------------------------------ track evaluation
  function camAt(t) {
    let v = { ...HOME };
    for (const ev of film.cam) {
      if (t < ev.t0) break;
      if (ev.from === undefined) ev.from = v;
      const p = soft(prog(t, ev.t0, ev.t1));
      v = { x: lerp(ev.from.x, ev.to.x, p), y: lerp(ev.from.y, ev.to.y, p), z: lerp(ev.from.z, ev.to.z, p) };
    }
    return v;
  }
  function cursorAt(t) {
    let v = { x: VW * 0.62, y: VH * 0.55 };
    for (const ev of film.cur) {
      if (t < ev.t0) break;
      if (ev.from === undefined) ev.from = v;
      const p = ease(prog(t, ev.t0, ev.t1));
      // gentle arc: control point pushed sideways by 12% of the distance
      const mx = (ev.from.x + ev.to.x) / 2;
      const my = (ev.from.y + ev.to.y) / 2;
      const dx = ev.to.x - ev.from.x;
      const dy = ev.to.y - ev.from.y;
      const cx = mx - dy * 0.12;
      const cy = my + dx * 0.12;
      const q = 1 - p;
      v = { x: q * q * ev.from.x + 2 * q * p * cx + p * p * ev.to.x, y: q * q * ev.from.y + 2 * q * p * cy + p * p * ev.to.y };
    }
    return v;
  }
  function cursorOpacity(t) {
    let on = false;
    let since = -99;
    for (const v of film.curVis) {
      if (v.t > t) break;
      on = v.on;
      since = v.t;
    }
    const p = prog(t, since, since + 0.3);
    return on ? p : 1 - p;
  }
  // stage transform of the window for camera c
  function winXform(c) {
    const s = BASE * c.z;
    let tx = W / 2 - c.x * s;
    let ty = H / 2 - c.y * s;
    const lo = Math.min(0, W - VW * s);
    const hi = Math.max(0, W - VW * s);
    tx = clamp(tx, lo, hi);
    const loY = Math.min(0, H - WH * s);
    const hiY = Math.max(0, H - WH * s);
    ty = clamp(ty, loY, hiY);
    if (c.z <= 1.0001) {
      tx = (W - VW * s) / 2;
      ty = (H - WH * s) / 2;
    }
    return { s, tx, ty };
  }

  // ------------------------------------------------------------ DOM
  const $ = (sel) => document.querySelector(sel);
  const el = (tag, cls, parent, html) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html !== undefined) e.innerHTML = html;
    if (parent) parent.appendChild(e);
    return e;
  };
  const imgs = new Map(); // file path -> <img>
  function img(path) {
    let i = imgs.get(path);
    if (!i) {
      i = el('img', 'shot', $('#shots'));
      i.decoding = 'sync';
      i.__path = path;
      imgs.set(path, i);
    }
    return i;
  }
  const fileOf = (key, frame) => {
    const s = shotOf(key);
    return `.work/shots/${s.ch}/${frame ?? s.file}`;
  };

  async function ensure(paths) {
    const keep = new Set(paths);
    for (const [p, i] of imgs) {
      if (!keep.has(p) && i.getAttribute('src')) {
        i.removeAttribute('src');
        i.__ok = false;
      }
    }
    await Promise.all(
      paths.map(async (p) => {
        const i = img(p);
        if (!i.__ok) {
          i.src = p;
          try {
            await i.decode();
          } catch (e) {
            console.error('decode failed', p);
          }
          i.__ok = true;
        }
      }),
    );
  }

  function neededAt(t) {
    const out = [];
    const W0 = t - 0.2;
    const W1 = t + 1.2;
    for (let i = 0; i < film.base.length; i++) {
      const b = film.base[i];
      const end = i + 1 < film.base.length ? film.base[i + 1].t + film.base[i + 1].fade : Infinity;
      if (b.t <= W1 && end >= W0) out.push(fileOf(b.key));
    }
    for (const ty of film.typing) {
      if (ty.t0 - 0.5 <= t && t <= typingEnd(ty.t0) + 0.3) {
        const s = shotOf(ty.key);
        for (const f of s.frames) out.push(fileOf(ty.key, f.file));
      }
    }
    for (const sp of film.sprites) if (sp.t0 - 0.5 <= t && t <= sp.t1 + 0.1) out.push(fileOf(sp.key));
    return [...new Set(out)];
  }
  function nextBaseAfter(t) {
    for (const b of film.base) if (b.t > t + 1e-6) return b.t;
    return Infinity;
  }
  function typingEnd(t) {
    for (const b of film.base) if (b.t > t + 1e-6) return b.t + (b.fade || 0);
    return Infinity;
  }

  // ------------------------------------------------------------ captions & cards
  const md = (s) =>
    s
      .replace(/(`[^`]+`)\.$/, '$1') // no full stop after a closing button chip
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .replace(/`(.+?)`/g, '<span class="ui">$1</span>')
      .replace(/\n/g, '<br>');
  const KIND_LABEL = { tip: 'Dica', rule: 'Importante', note: 'Atenção' };

  function buildCaptions() {
    const root = $('#captions');
    for (const c of film.caps) {
      const box = el('div', `cap cap-${c.kind} pos-${typeof c.pos === 'string' ? c.pos : 'xy'}`, root);
      if (KIND_LABEL[c.kind]) el('div', 'cap-tag', box, KIND_LABEL[c.kind]);
      el('div', 'cap-text', box, md(c.html));
      if (typeof c.pos === 'object') {
        box.style.left = c.pos.x + 'px';
        box.style.top = c.pos.y + 'px';
      }
      c.el = box;
    }
  }
  // Caption boxes shrink to their longest line: text-wrap: balance shortens the lines but
  // leaves the box as wide as before. Layout-only (offset sizes), so the stage scale is moot.
  function fitCaption(cap) {
    cap.fitted = true;
    const txt = cap.el.querySelector('.cap-text');
    const h0 = txt.offsetHeight;
    let lo = 40;
    let hi = Math.ceil(txt.offsetWidth);
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      txt.style.width = mid + 'px';
      if (txt.offsetHeight > h0 + 1) lo = mid;
      else hi = mid;
    }
    txt.style.width = hi + 1 + 'px';
  }
  function buildHighlights() {
    const root = $('#hls');
    for (const h of film.hls) {
      const ring = el('div', h.spot ? 'hl spot' : 'hl', root);
      ring.style.borderRadius = h.radius + 'px';
      h.el = ring;
      if (h.label) {
        h.lab = el('div', 'hl-label', $('#labels'), md(h.label));
      }
    }
  }

  // ------------------------------------------------------------ render
  let built = false;
  function build() {
    if (built) return;
    built = true;
    buildCaptions();
    buildHighlights();
    window.Cards.build(film);
    window.__duration = film.T;
    window.__cues = film.cues.slice().sort((a, b) => a.t - b.t);
    window.__music = {
      duration: film.T,
      chapters: film.chapters.map((c) => ({ n: c.n, title: c.title, t0: c.t0, t1: c.t1 })),
      cards: film.cards.map((c) => ({ kind: c.kind, t0: c.t0, t1: c.t1 })),
    };
    window.__chapters = film.chapters.map((c) => ({ n: c.n, title: c.title, t0: c.t0, t1: c.t1 }));
    // camera/cursor start values are resolved lazily in time order; walk once so
    // out-of-order frames see the same values.
    for (let t = 0; t <= film.T; t += 0.05) {
      camAt(t);
      cursorAt(t);
    }
  }

  async function render(t) {
    build();
    await ensure(neededAt(t));

    const cardCover = window.Cards.render(t);
    const winVisible = cardCover < 0.999;
    S($('#win'), { visibility: winVisible ? 'visible' : 'hidden' });
    S($('#chrome'), { visibility: winVisible ? 'visible' : 'hidden' });
    if (!winVisible) return;

    // camera
    const c = camAt(t);
    const { s, tx, ty } = winXform(c);
    S($('#win'), { transform: `translate(${tx.toFixed(2)}px, ${ty.toFixed(2)}px) scale(${s.toFixed(5)})` });
    const toStage = (p) => ({ x: tx + p.x * s, y: ty + (p.y + BAR) * s });

    // base shots with crossfade
    let i = -1;
    for (let k = 0; k < film.base.length; k++) if (film.base[k].t <= t + 1e-6) i = k;
    const vis = new Map();
    if (i >= 0) {
      const cur = film.base[i];
      const a = cur.fade > 0 ? E.outQuad(prog(t, cur.t, cur.t + cur.fade)) : 1;
      if (a < 1 && i > 0) vis.set(fileOf(film.base[i - 1].key), { o: 1, z: 1 });
      vis.set(fileOf(cur.key), { o: a, z: 2 });
      const url = shotOf(cur.key).url;
      if (url !== undefined && $('#url').__u !== url) {
        $('#url').__u = url;
        $('#url').textContent = url;
      }
    }
    // typing crops
    for (const ty of film.typing) {
      if (t < ty.t0 || t >= typingEnd(ty.t0)) continue;
      const sh = shotOf(ty.key);
      const typed = Math.floor((t - ty.t0) * ty.cps + 1e-6);
      let f = sh.frames[0];
      for (const fr of sh.frames) if (fr.n <= typed) f = fr;
      vis.set(fileOf(ty.key, f.file), { o: 1, z: 3, clip: sh.clip });
    }
    // sprites (drag ghosts)
    for (const sp of film.sprites) {
      if (t < sp.t0 || t > sp.t1) continue;
      const p = ease(prog(t, sp.t0, sp.t1));
      vis.set(fileOf(sp.key), { o: 1, z: 4, sprite: sp, p });
    }
    for (const [p, im] of imgs) {
      const v = vis.get(p);
      if (!v) {
        S(im, { display: 'none' });
        continue;
      }
      if (v.sprite) {
        const sp = v.sprite;
        const x = lerp(sp.clip.x, sp.to.x + sp.to.w / 2 - sp.clip.w / 2, v.p);
        const y = lerp(sp.clip.y, sp.to.y + sp.to.h / 2 - sp.clip.h / 2, v.p);
        S(im, {
          display: 'block',
          opacity: '1',
          zIndex: '4',
          left: `${x - sp.clip.x}px`,
          top: `${y - sp.clip.y}px`,
          width: `${VW}px`,
          height: `${VH}px`,
          clipPath: `inset(${sp.clip.y}px ${VW - sp.clip.x - sp.clip.w}px ${VH - sp.clip.y - sp.clip.h}px ${sp.clip.x}px round 10px)`,
          filter: 'drop-shadow(0 18px 30px rgba(0,0,0,.28))',
          transform: `rotate(${(Math.sin(v.p * Math.PI) * 2.5).toFixed(2)}deg)`,
        });
        continue;
      }
      if (v.clip) {
        S(im, {
          display: 'block',
          opacity: '1',
          zIndex: String(v.z),
          left: `${v.clip.x}px`,
          top: `${v.clip.y}px`,
          width: `${v.clip.w}px`,
          height: `${v.clip.h}px`,
          clipPath: 'none',
          filter: 'none',
          transform: 'none',
        });
        continue;
      }
      S(im, {
        display: 'block',
        opacity: v.o.toFixed(4),
        zIndex: String(v.z),
        left: '0px',
        top: '0px',
        width: `${VW}px`,
        height: `${VH}px`,
        clipPath: 'none',
        filter: 'none',
        transform: 'none',
      });
    }

    // highlights (inside the zoomed screen) + labels (stage space)
    for (const h of film.hls) {
      const inn = E.outCubic(prog(t, h.t0, h.t0 + 0.35));
      const out = 1 - prog(t, h.t1 - 0.3, h.t1);
      const o = t < h.t0 || t > h.t1 ? 0 : Math.min(inn, out);
      if (o <= 0) {
        S(h.el, { display: 'none' });
        if (h.lab) S(h.lab, { display: 'none' });
        continue;
      }
      const r = h.rect;
      const grow = lerp(10, 0, inn);
      S(h.el, {
        display: 'block',
        opacity: o.toFixed(3),
        left: `${r.x - h.pad - grow}px`,
        top: `${r.y - h.pad - grow}px`,
        width: `${r.w + 2 * (h.pad + grow)}px`,
        height: `${r.h + 2 * (h.pad + grow)}px`,
        borderWidth: `${(3 / s).toFixed(3)}px`,
        '--spot': h.spot ? (0.5 * o).toFixed(3) : '0',
      });
      if (h.lab) {
        const tl = toStage({ x: r.x + r.w / 2, y: h.labelPos === 'top' ? r.y - h.pad : r.y + r.h + h.pad });
        S(h.lab, {
          display: 'block',
          opacity: o.toFixed(3),
          left: `${tl.x.toFixed(1)}px`,
          top: `${tl.y.toFixed(1)}px`,
          transform: h.labelPos === 'top' ? `translate(-50%, calc(-100% - ${14 + grow}px))` : `translate(-50%, ${14 + grow}px)`,
        });
      }
    }

    // cursor
    const co = cursorOpacity(t);
    const cp = toStage(cursorAt(t));
    let press = 0;
    let ripple = null;
    let rp = cp;
    for (const k of film.clicks) {
      const d = t - k.t;
      if (d >= -0.06 && d < 0.14) press = Math.max(press, 1 - Math.abs(d - 0.02) / 0.12);
      if (d >= 0 && d < 0.55) {
        ripple = d / 0.55;
        // The ring stays where the click landed, even when the cursor moves on straight away.
        rp = k.at ? toStage(k.at) : cp;
      }
    }
    const cs = (1 - 0.14 * clamp(press)) * (0.9 + 0.1 * Math.min(c.z, 1.6));
    S($('#cursor'), {
      opacity: co.toFixed(3),
      transform: `translate(${cp.x.toFixed(1)}px, ${cp.y.toFixed(1)}px) scale(${cs.toFixed(3)})`,
    });
    if (ripple !== null && co > 0) {
      const r = E.outCubic(ripple);
      S($('#ripple'), {
        display: 'block',
        opacity: ((1 - ripple) * 0.9).toFixed(3),
        transform: `translate(${rp.x.toFixed(1)}px, ${rp.y.toFixed(1)}px) translate(-50%, -50%) scale(${(0.3 + r * 1.2).toFixed(3)})`,
      });
    } else S($('#ripple'), { display: 'none' });

    // captions
    for (const cap of film.caps) {
      const inn = E.outCubic(prog(t, cap.t0, cap.t0 + 0.4));
      const out = E.inQuad(prog(t, cap.t1 - 0.3, cap.t1));
      const on = t >= cap.t0 && t <= cap.t1;
      if (!on) {
        S(cap.el, { display: 'none' });
        continue;
      }
      S(cap.el, {
        display: 'flex',
        opacity: Math.min(inn, 1 - out).toFixed(3),
        '--dy': `${((1 - inn) * 16 + out * 8).toFixed(1)}px`,
      });
      if (!cap.fitted) fitCaption(cap);
    }
  }

  window.__ready = (async () => {
    await document.fonts.ready;
    await Promise.all([...document.fonts].map((f) => f.load().catch(() => null)));
  })();
  window.__render = render;
  window.__film = film;
})();
