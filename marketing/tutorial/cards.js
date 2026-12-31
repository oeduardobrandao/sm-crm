// Full-screen cards: intro, chapter openers, outro. Pure functions of time.
(function () {
  const { clamp, prog, E, S, lerp } = M;
  const $ = (s) => document.querySelector(s);
  const el = (tag, cls, parent, html) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html !== undefined) e.innerHTML = html;
    if (parent) parent.appendChild(e);
    return e;
  };
  const md = (s) => s.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>');
  const IN = 0.55;
  const OUT = 0.6;
  // Beats of the phone card, in seconds from its start.
  const PHONE = { type: 4.2, send: 5.6, dm: 8.4 };
  let cards = [];
  let chapters = [];

  function logo(parent) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '284 -8 1188 200');
    svg.classList.add('logo');
    const letters = [];
    for (const d of window.LOGO_LETTERS) {
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      p.setAttribute('d', d);
      p.setAttribute('fill', '#fff');
      svg.appendChild(p);
      letters.push(p);
    }
    parent.appendChild(svg);
    return letters;
  }

  function chapterList(parent, current) {
    const list = el('ol', 'chlist', parent);
    return chapters.map((c) => {
      const li = el('li', c.n === current ? 'on' : c.n < current ? 'done' : '', list);
      el('span', 'num', li, String(c.n).padStart(2, '0'));
      el('span', 'name', li, c.title);
      return li;
    });
  }

  let filmEnd = Infinity;
  function build(film) {
    chapters = film.chapters.filter((c) => c.n > 0);
    cards = film.cards;
    filmEnd = film.T;
    const root = $('#cards');
    for (const c of cards) {
      const box = el('div', `card card-${c.kind}`, root);
      el('div', 'glow g1', box);
      el('div', 'glow g2', box);
      const d = c.data || {};
      c.el = box;
      c.parts = {};
      if (c.kind === 'intro') {
        const top = el('div', 'intro-top', box);
        c.parts.letters = logo(top);
        c.parts.kicker = el('div', 'kicker', box, d.kicker || '');
        c.parts.title = el('h1', 'title', box, md(d.title));
        c.parts.sub = el('p', 'sub', box, md(d.sub || ''));
        const wrap = el('div', 'intro-list', box);
        el('div', 'list-head', wrap, 'Neste vídeo');
        c.parts.items = chapterList(wrap, 0);
      } else if (c.kind === 'chapter') {
        const left = el('div', 'ch-left', box);
        c.parts.num = el('div', 'ch-num', left, String(d.n).padStart(2, '0'));
        c.parts.title = el('h1', 'title', left, md(d.title));
        c.parts.sub = el('p', 'sub', left, md(d.sub || ''));
        const right = el('div', 'ch-right', box);
        c.parts.items = chapterList(right, d.n);
      } else if (c.kind === 'prompt') {
        // An example request to an AI assistant: plain Mesaas styling, no chat UI.
        c.parts.kicker = el('div', 'kicker', box, d.kicker || '');
        const q = el('div', 'quote', box);
        c.parts.text = el('span', 'q-text', q, '');
        c.parts.caret = el('span', 'q-caret', q, '');
        c.parts.full = d.text || '';
        c.parts.foot = el('p', 'sub', box, md(d.foot || ''));
      } else if (c.kind === 'phone') {
        // Generic phone (no platform logo): a story, the reply, and the automatic DM.
        const ph = el('div', 'phone', box);
        const scr = el('div', 'ph-screen', ph);
        const st = el('div', 'ph-story', scr, window.STORY_ART || '');
        el('div', 'ph-bars', st, '<i></i><i></i><i></i>');
        el('div', 'ph-head', st, `<span class="av">${d.initials}</span><b>${d.account}</b>`);
        const reply = el('div', 'ph-reply', st);
        c.parts.replyText = el('span', '', reply, '');
        c.parts.send = el('em', '', reply, 'Enviar');
        const dm = el('div', 'ph-dm', scr);
        el('div', 'ph-dmhead', dm, `<span class="av">${d.initials}</span><b>${d.account}</b>`);
        const th = el('div', 'ph-thread', dm);
        c.parts.mine = el('div', 'ph-mine', th, `<small>Você respondeu ao story</small><div class="thumb">${window.STORY_ART || ''}</div><p>${d.reply}</p>`);
        c.parts.dots = el('div', 'ph-dots', th, '<i></i><i></i><i></i>');
        c.parts.auto = el('div', 'ph-auto', th, `<p>${d.dm}</p><span>${d.button}</span>`);
        c.parts.dm = dm;
        const right = el('div', 'ph-side', box);
        el('div', 'kicker', right, d.kicker || '');
        c.parts.lines = d.lines.map((x, i) => {
          const li = el('div', 'ph-line', right);
          el('span', 'num', li, String(i + 1));
          el('span', 'name', li, md(x));
          return li;
        });
      } else if (c.kind === 'path') {
        c.parts.kicker = el('div', 'kicker', box, d.kicker || '');
        c.parts.title = el('h1', 'title', box, md(d.title));
        const ol = el('ol', 'path', box);
        c.parts.items = d.steps.map((x, i) => {
          const li = el('li', '', ol);
          el('span', 'num', li, String(i + 1));
          el('span', 'name', li, md(x));
          if (i === d.steps.length - 1) c.parts.knob = el('i', 'knob', el('span', 'switch', li));
          return li;
        });
        c.parts.foot = el('p', 'sub', box, md(d.foot || ''));
      } else if (c.kind === 'outro') {
        c.parts.title = el('h1', 'title', box, md(d.title));
        const ul = el('ul', 'recap', box);
        c.parts.items = (d.recap || []).map((r) => {
          const li = el('li', '', ul);
          el(
            'span',
            'tick',
            li,
            '<svg viewBox="0 0 24 24" width="30" height="30"><path d="M20 6 9 17l-5-5" fill="none" stroke="#12151a" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
          );
          el('span', 'name', li, md(r));
          return li;
        });
        c.parts.next = el('div', 'next', box, md(d.next || ''));
        c.parts.help = el('div', 'help', box, md(d.help || ''));
        const foot = el('div', 'outro-logo', box);
        c.parts.letters = logo(foot);
      }
    }
  }

  const d0 = (c) => c.data || {};
  // Returns how much of the frame the cards cover (0..1).
  function render(t) {
    let cover = 0;
    for (let i = 0; i < cards.length; i++) {
      const c = cards[i];
      const next = cards[i + 1];
      // A card handing straight over to another stays fully up under it while the next
      // one fades in (else the empty window flashes between them), and the film's last
      // card never fades out (else the video ends back on the screen behind it).
      const hold = (next && Math.abs(next.t0 - c.t1) < 0.01) || Math.abs(c.t1 - filmEnd) < 0.01;
      const on = t >= c.t0 - 0.001 && t <= c.t1 + (next && hold ? IN : 0);
      if (!on) {
        S(c.el, { display: 'none' });
        continue;
      }
      const lt = t - c.t0;
      const dur = c.t1 - c.t0;
      const a = c.t0 < 0.01 ? 1 : E.outCubic(prog(lt, 0, IN));
      const b = hold ? 1 : 1 - E.inOutCubic(prog(lt, dur - OUT, dur));
      const o = Math.min(a, b);
      cover = Math.max(cover, o);
      S(c.el, { display: 'block', opacity: o.toFixed(4), transform: `scale(${lerp(1.03, 1, a) * lerp(0.985, 1, b)})` });
      const P = c.parts;
      const rise = (x, t0, d = 0.6) => {
        const p = E.outCubic(prog(lt, t0, t0 + d));
        S(x, { opacity: p.toFixed(3), transform: `translateY(${((1 - p) * 26).toFixed(1)}px)` });
      };
      if (c.kind === 'intro') {
        P.letters.forEach((l, i) => {
          const p = E.outBack(prog(lt, 0.25 + i * 0.07, 0.25 + i * 0.07 + 0.55), 1.4);
          S(l, { opacity: clamp(p * 1.5).toFixed(3), transform: `translateY(${((1 - p) * 60).toFixed(1)}px)` });
        });
        rise(P.kicker, 0.9);
        rise(P.title, 1.1);
        rise(P.sub, 1.45);
        P.items.forEach((li, i) => rise(li, 2.0 + i * 0.16, 0.5));
      } else if (c.kind === 'chapter') {
        const p = E.outCubic(prog(lt, 0.15, 0.85));
        S(P.num, { opacity: p.toFixed(3), transform: `translateY(${((1 - p) * 40).toFixed(1)}px)` });
        rise(P.title, 0.35);
        rise(P.sub, 0.6);
        P.items.forEach((li, i) => {
          const q = E.outCubic(prog(lt, 0.3 + i * 0.05, 0.8 + i * 0.05));
          S(li, { opacity: q.toFixed(3), transform: `translateX(${((1 - q) * 24).toFixed(1)}px)` });
        });
      } else if (c.kind === 'prompt') {
        rise(P.kicker, 0.3);
        const chars = [...P.full];
        const n = Math.max(0, Math.min(chars.length, Math.floor((lt - 0.9) * (d0(c).cps || 32))));
        const txt = chars.slice(0, n).join('');
        if (P.text.__n !== n) {
          P.text.__n = n;
          P.text.textContent = txt;
        }
        S(P.caret, { opacity: n < chars.length || Math.floor(lt * 2) % 2 === 0 ? '1' : '0' });
        rise(P.foot, 0.9 + chars.length / (d0(c).cps || 32) + 0.4);
      } else if (c.kind === 'phone') {
        const T = PHONE;
        const chars = [...c.data.reply];
        const n = clamp(Math.floor((lt - T.type) * 7), 0, chars.length);
        const typed = chars.slice(0, n).join('');
        if (P.replyText.__v !== typed) {
          P.replyText.__v = typed;
          P.replyText.textContent = typed || 'Enviar mensagem';
          P.replyText.className = typed ? 'on' : '';
        }
        S(P.send, { opacity: n ? '1' : '0', transform: `scale(${1 - 0.15 * (1 - clamp(Math.abs(lt - T.send) / 0.15))})` });
        const k = E.outCubic(prog(lt, T.send + 0.2, T.send + 0.75));
        S(P.dm, { transform: `translateX(${((1 - k) * 100).toFixed(2)}%)` });
        rise(P.mine, T.send + 0.5, 0.4);
        const dotsOn = lt > T.dm - 1.1 && lt < T.dm;
        S(P.dots, { display: dotsOn ? 'flex' : 'none' });
        [...P.dots.children].forEach((x, i) => S(x, { opacity: (0.35 + 0.5 * Math.abs(Math.sin(lt * 5 - i * 0.7))).toFixed(3) }));
        const q = E.outBack(prog(lt, T.dm, T.dm + 0.45), 1.3);
        S(P.auto, { opacity: clamp(q * 1.6).toFixed(3), transform: `scale(${lerp(0.86, 1, q).toFixed(4)})` });
        const at = [0.7, T.type, T.dm];
        const cur = lt >= T.dm ? 2 : lt >= T.type ? 1 : 0;
        P.lines.forEach((li, i) => {
          rise(li, 0.5 + i * 0.15);
          li.classList.toggle('on', i === cur && lt >= at[0]);
        });
      } else if (c.kind === 'path') {
        rise(P.kicker, 0.2);
        rise(P.title, 0.35);
        P.items.forEach((li, i) => rise(li, 0.9 + i * 0.55, 0.5));
        const k = E.inOutCubic(prog(lt, 1.7 + P.items.length * 0.55, 2.0 + P.items.length * 0.55));
        S(P.knob, { transform: `translateX(${(k * 34).toFixed(1)}px)` });
        P.knob.parentNode.style.background = k > 0.5 ? '#34c759' : '#4a5160';
        rise(P.foot, 2.3 + P.items.length * 0.55);
      } else if (c.kind === 'outro') {
        rise(P.title, 0.3);
        P.items.forEach((li, i) => {
          rise(li, 0.8 + i * 0.28, 0.5);
          const k = E.outBack(prog(lt, 1.0 + i * 0.28, 1.35 + i * 0.28), 2);
          S(li.firstChild, { transform: `scale(${clamp(k, 0, 1.2).toFixed(3)})` });
        });
        const n = P.items.length;
        rise(P.next, 1.2 + n * 0.28);
        rise(P.help, 1.6 + n * 0.28);
        P.letters.forEach((l, i) => {
          const p = E.outCubic(prog(lt, 2.0 + n * 0.28 + i * 0.05, 2.5 + n * 0.28 + i * 0.05));
          S(l, { opacity: p.toFixed(3) });
        });
      }
    }
    return cover;
  }

  window.Cards = { build, render };
})();
