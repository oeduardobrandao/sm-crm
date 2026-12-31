// Tiny deterministic motion toolkit. Everything is a pure function of time.
(function () {
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const prog = (t, a, b) => clamp((t - a) / (b - a));
  const mix = (a, b, t) => a.map((v, i) => lerp(v, b[i], t));

  // Easings (Penner + a few custom). All map [0,1] -> [0,1].
  const E = {
    linear: (t) => t,
    inQuad: (t) => t * t,
    outQuad: (t) => 1 - (1 - t) * (1 - t),
    inCubic: (t) => t * t * t,
    outCubic: (t) => 1 - Math.pow(1 - t, 3),
    inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
    inQuart: (t) => t * t * t * t,
    outQuart: (t) => 1 - Math.pow(1 - t, 4),
    inOutQuart: (t) => (t < 0.5 ? 8 * t ** 4 : 1 - Math.pow(-2 * t + 2, 4) / 2),
    outQuint: (t) => 1 - Math.pow(1 - t, 5),
    inOutQuint: (t) => (t < 0.5 ? 16 * t ** 5 : 1 - Math.pow(-2 * t + 2, 5) / 2),
    inExpo: (t) => (t === 0 ? 0 : Math.pow(2, 10 * t - 10)),
    outExpo: (t) => (t === 1 ? 1 : 1 - Math.pow(2, -10 * t)),
    inOutExpo: (t) =>
      t === 0 ? 0 : t === 1 ? 1 : t < 0.5 ? Math.pow(2, 20 * t - 10) / 2 : (2 - Math.pow(2, -20 * t + 10)) / 2,
    outBack: (t, s = 1.70158) => 1 + (s + 1) * Math.pow(t - 1, 3) + s * Math.pow(t - 1, 2),
    inBack: (t, s = 1.70158) => (s + 1) * t * t * t - s * t * t,
    // Apple-ish ease used across the landing (cubic-bezier(.2,.8,.2,1)) approximated
    apple: (t) => bezier(0.2, 0.8, 0.2, 1)(t),
    snap: (t) => bezier(0.7, 0, 0.1, 1)(t),
    whip: (t) => bezier(0.85, 0, 0.05, 1)(t),
  };

  // Damped spring response 0 -> 1 (overshoots). f = frequency (Hz), z = damping ratio.
  function spring(t, f = 2.2, z = 0.45) {
    if (t <= 0) return 0;
    const w = 2 * Math.PI * f;
    const wd = w * Math.sqrt(1 - z * z);
    return 1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + ((z * w) / wd) * Math.sin(wd * t));
  }

  // cubic-bezier solver (x -> y), same maths as CSS timing functions
  function bezier(x1, y1, x2, y2) {
    const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
    const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
    const sx = (t) => ((ax * t + bx) * t + cx) * t;
    const sy = (t) => ((ay * t + by) * t + cy) * t;
    const dx = (t) => (3 * ax * t + 2 * bx) * t + cx;
    return (x) => {
      if (x <= 0) return 0;
      if (x >= 1) return 1;
      let t = x;
      for (let i = 0; i < 8; i++) {
        const e = sx(t) - x;
        if (Math.abs(e) < 1e-6) break;
        const d = dx(t);
        if (Math.abs(d) < 1e-6) break;
        t -= e / d;
      }
      return sy(clamp(t));
    };
  }

  // tween(t, start, end, from, to, ease)
  const tw = (t, a, b, from, to, ease = E.outCubic) => lerp(from, to, ease(prog(t, a, b)));

  // Keyframe track: [[time, value, easeIntoThisKey], ...]
  function track(t, keys) {
    if (t <= keys[0][0]) return keys[0][1];
    for (let i = 1; i < keys.length; i++) {
      const [t1, v1, ez] = keys[i];
      const [t0, v0] = keys[i - 1];
      if (t <= t1) {
        const p = (ez || E.inOutCubic)(prog(t, t0, t1));
        return Array.isArray(v0) ? mix(v0, v1, p) : lerp(v0, v1, p);
      }
    }
    return keys[keys.length - 1][1];
  }

  // Deterministic hash noise
  const hash = (n) => {
    const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
    return s - Math.floor(s);
  };
  const vnoise = (x) => {
    const i = Math.floor(x), f = x - i;
    const u = f * f * (3 - 2 * f);
    return lerp(hash(i), hash(i + 1), u) * 2 - 1;
  };

  // Split an element's text into spans per char (keeps words together for wrapping)
  function splitChars(el) {
    const text = el.textContent;
    el.textContent = '';
    const chars = [];
    for (const word of text.split(/(\s+)/)) {
      if (/^\s+$/.test(word)) {
        el.appendChild(document.createTextNode(' '));
        continue;
      }
      const w = document.createElement('span');
      w.className = 'w';
      for (const ch of word) {
        const c = document.createElement('span');
        c.className = 'c';
        c.textContent = ch;
        w.appendChild(c);
        chars.push(c);
      }
      el.appendChild(w);
    }
    return chars;
  }

  const fmtBR = (n, dec = 0) =>
    n.toLocaleString('pt-BR', { minimumFractionDigits: dec, maximumFractionDigits: dec });

  // Style setter that skips no-op writes (keeps layout churn low)
  function S(el, props) {
    for (const k in props) {
      const v = props[k];
      if (el.__s === undefined) el.__s = {};
      if (el.__s[k] !== v) {
        el.__s[k] = v;
        if (k.startsWith('--')) el.style.setProperty(k, v);
        else el.style[k] = v;
      }
    }
  }

  window.M = { clamp, lerp, prog, mix, E, spring, bezier, tw, track, hash, vnoise, splitChars, fmtBR, S };
})();
