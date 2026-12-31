"""Procedural soundtrack for the Mesaas tutorial.

Everything is synthesised with numpy (no samples, no licences): a warm, low-key
90 BPM electric-piano groove that follows the film's structure (quiet intro,
drums out under each chapter card, a fuller outro), plus soft UI sound design
driven by the cue list the page exports (cues.json, written by `node cues.mjs`).

    python3 audio.py cues.json music.wav sfx.wav

Music and SFX are written as separate stems so a licensed track can replace
the music without losing the UI sounds.
"""
import json
import sys

import numpy as np

SR = 48000
BPM = 90
BEAT = 60 / BPM
BAR = BEAT * 4
rng = np.random.default_rng(11)

cues = json.load(open(sys.argv[1]))
MUSIC = cues['music']
DUR = float(MUSIC['duration'])
N = int((DUR + 4) * SR)


# ---------------------------------------------------------------- helpers
def mtof(m):
    return 440.0 * 2 ** ((m - 69) / 12)


def tt(dur):
    return np.arange(int(dur * SR)) / SR


class Bus:
    def __init__(self):
        self.L = np.zeros(N, dtype=np.float32)
        self.R = np.zeros(N, dtype=np.float32)

    def add(self, sig, t0, gain=1.0, pan=0.0):
        i0 = int(round(t0 * SR))
        if i0 >= N:
            return
        if sig.ndim == 1:
            a = (pan + 1) * np.pi / 4
            l, r = sig * np.cos(a), sig * np.sin(a)
        else:
            l, r = sig[0], sig[1]
        if i0 < 0:
            l, r = l[-i0:], r[-i0:]
            i0 = 0
        n = min(len(l), N - i0)
        self.L[i0:i0 + n] += (l[:n] * gain).astype(np.float32)
        self.R[i0:i0 + n] += (r[:n] * gain).astype(np.float32)

    def st(self):
        return np.stack([self.L, self.R]).astype(np.float64)


def fft_filter(sig, fn):
    n = len(sig)
    size = 1 << (n - 1).bit_length()
    S = np.fft.rfft(sig, size)
    f = np.fft.rfftfreq(size, 1 / SR)
    return np.fft.irfft(S * fn(f), size)[:n]


def lp(fc, order=2):
    return lambda f: 1 / np.sqrt(1 + (f / fc) ** (2 * order))


def hp(fc, order=2):
    return lambda f: 1 / np.sqrt(1 + (fc / np.maximum(f, 1)) ** (2 * order))


def bp(fc, width_oct=1.0):
    return lambda f: np.exp(-((np.log2(np.maximum(f, 1) / fc)) / width_oct) ** 2)


def noise(dur):
    return rng.standard_normal(int(dur * SR))


def conv_ola(sig, ir, block=SR * 8):
    """Overlap-add FFT convolution (bounded memory)."""
    out = np.zeros(len(sig) + len(ir))
    size = 1 << (block + len(ir) - 1).bit_length()
    IR = np.fft.rfft(ir, size)
    for s in range(0, len(sig), block):
        seg = sig[s:s + block]
        y = np.fft.irfft(np.fft.rfft(seg, size) * IR, size)[: len(seg) + len(ir) - 1]
        out[s:s + len(y)] += y
    return out[: len(sig)]


def reverb_ir(decay=2.4, dur=3.2, damp=4200):
    t = tt(dur)
    irs = []
    for _ in range(2):
        n = rng.standard_normal(len(t)) * np.exp(-t * 6.9 / decay)
        n = fft_filter(n, lp(damp, 1))
        n[: int(0.02 * SR)] *= np.linspace(0, 1, int(0.02 * SR))
        irs.append(n / np.sqrt(np.sum(n ** 2)))
    return irs


# ---------------------------------------------------------------- instruments
def epiano(freq, dur, vel=1.0):
    """2-op FM electric piano: bell attack that mellows, tine partial, gentle tremolo."""
    t = tt(dur + 1.6)
    idx = 1.9 * np.exp(-t * 3.2) * vel + 0.25
    mod = np.sin(2 * np.pi * freq * t) * idx
    car = np.sin(2 * np.pi * freq * t + mod)
    tine = np.sin(2 * np.pi * freq * 7.02 * t) * np.exp(-t * 28) * 0.18 * vel
    env = np.exp(-t * 0.9) * np.minimum(1, t / 0.003)
    rel = np.clip((dur + 1.6 - t) / 1.6, 0, 1) ** 2 if dur < 1.6 else 1
    s = (car + tine) * env * rel * vel
    trem = 0.5 + 0.5 * np.sin(2 * np.pi * 4.6 * t)
    return np.stack([s * (0.78 + 0.22 * trem), s * (0.78 + 0.22 * (1 - trem))])


def bass(freq, dur, vel=1.0):
    t = tt(dur + 0.25)
    s = np.sin(2 * np.pi * freq * t) + 0.18 * np.sin(4 * np.pi * freq * t) + 0.06 * np.sin(6 * np.pi * freq * t)
    env = np.minimum(1, t / 0.012) * np.exp(-t * 0.8)
    env *= np.clip((dur + 0.25 - t) / 0.25, 0, 1)
    return np.tanh(s * env * 1.3) * vel


def pad(freqs, dur, bright=1500):
    """Detuned saws, low-passed, slow swell. Returns stereo."""
    n = int(dur * SR)
    t = np.arange(n) / SR
    L = np.zeros(n)
    R = np.zeros(n)
    for f in freqs:
        for k, det in enumerate((-0.09, 0.0, 0.09)):
            ff = f * 2 ** (det / 12)
            ph = (rng.random() + ff * t) % 1.0
            s = 2 * ph - 1
            if k == 0:
                L += s
            elif k == 2:
                R += s
            else:
                L += s * 0.7
                R += s * 0.7
    att = np.minimum(1, t / 1.2)
    rel = np.clip((dur - t) / 1.2, 0, 1)
    env = att * rel
    L = fft_filter(L, lp(bright, 2)) * env
    R = fft_filter(R, lp(bright, 2)) * env
    return np.stack([L, R]) / (len(freqs) * 2.2)


def pluck(freq, vel=1.0):
    t = tt(0.9)
    s = np.sin(2 * np.pi * freq * t) + 0.3 * np.sin(4 * np.pi * freq * t) * np.exp(-t * 12)
    return s * np.exp(-t * 7) * np.minimum(1, t / 0.002) * vel


def kick(v=1.0):
    t = tt(0.45)
    f = 46 + 90 * np.exp(-t * 32)
    ph = 2 * np.pi * np.cumsum(f) / SR
    return np.tanh(np.sin(ph) * np.exp(-t * 7.5) * 1.4) * v


def snap(v=1.0):
    t = tt(0.3)
    n = fft_filter(noise(0.3), bp(1900, 1.1)) * np.exp(-t * 26)
    body = np.sin(2 * np.pi * 190 * t) * np.exp(-t * 40) * 0.5
    return (n * 0.9 + body) * v


def hat(v=1.0, open_=False):
    t = tt(0.25 if open_ else 0.08)
    n = fft_filter(noise(len(t) / SR), hp(7500, 2))
    return n * np.exp(-t * (14 if open_ else 60)) * v


def shaker(v=1.0):
    t = tt(0.12)
    n = fft_filter(noise(0.12), bp(6000, 0.8))
    env = np.sin(np.pi * np.clip(t / 0.12, 0, 1)) ** 2
    return n * env * v


# ---------------------------------------------------------------- harmony
# F major, two progressions (4 bars each). Chords as MIDI notes (voicing), root.
PROG = {
    'A': [
        ([53, 57, 60, 64, 67], 41),  # Fmaj9
        ([50, 53, 57, 60, 64], 38),  # Dm9
        ([46, 50, 53, 57, 60], 34),  # Bbmaj9
        ([48, 53, 55, 57, 62], 36),  # C6/9sus
    ],
    'B': [
        ([45, 52, 55, 60, 64], 33),  # Am9-ish
        ([50, 53, 57, 60, 64], 38),  # Dm9
        ([43, 50, 53, 58, 62], 31),  # Gm9
        ([48, 52, 55, 58, 62], 36),  # C9
    ],
}

cards = MUSIC.get('cards', [])
chapters = MUSIC.get('chapters', [])


def mode_at(t):
    for c in cards:
        if c['t0'] - 0.1 <= t < c['t1'] - 0.2:
            return c['kind']
    return 'groove'


def chapter_at(t):
    n = 0
    for c in chapters:
        if c['t0'] <= t:
            n = c['n']
    return n


keys = Bus()
low = Bus()
drums = Bus()
pads = Bus()
arp = Bus()

nbars = int(np.ceil((DUR + 2) / BAR))
for b in range(nbars):
    t0 = b * BAR
    if t0 > DUR + 0.5:
        break
    mid = mode_at(t0 + BAR / 2)
    start = mode_at(t0 + 0.05)
    ch = chapter_at(t0 + BAR / 2)
    prog = PROG['A' if (b // 8) % 2 == 0 else 'B']
    notes, root = prog[b % 4]
    fade = np.clip((DUR - t0) / 6, 0, 1)
    intro = mid == 'intro' or t0 < 2
    outro = mid == 'outro'
    card = mid in ('chapter',) or start == 'chapter'

    # pad bed everywhere, brighter on cards
    pads.add(pad([mtof(n) for n in notes[1:4]], BAR + 1.3, bright=2400 if (card or intro) else 1300), t0, 0.55 * fade)

    # electric piano comping
    vel_scale = 0.75 if intro else 0.9
    pattern = [(0, 1.0, 2.2)] if (intro or card) else [(0, 1.0, 1.3), (1.5, 0.62, 0.9), (3, 0.5, 0.9)]
    for beat, vel, hold in pattern:
        for i, n in enumerate(notes[1:]):
            strum = i * 0.012
            keys.add(epiano(mtof(n), hold * BEAT, vel * vel_scale * (0.9 - i * 0.05)), t0 + beat * BEAT + strum, 0.16 * fade, pan=-0.3 + i * 0.15)

    # bass (not on intro / chapter cards)
    if not intro and not card:
        for beat, dur, oct_ in ((0, 1.4, 0), (1.5, 0.45, 12), (2.5, 1.2, 0)):
            low.add(bass(mtof(root + oct_), dur * BEAT, 0.9), t0 + beat * BEAT, 0.34 * fade)

    # drums
    if not intro and not card:
        swing = 0.16 * BEAT / 2
        for beat in (0, 2.5) if b % 2 else (0, 2):
            drums.add(kick(0.9), t0 + beat * BEAT, 0.42 * fade)
        for beat in (1, 3):
            drums.add(snap(0.8), t0 + beat * BEAT, 0.12 * fade, pan=0.05)
        density = 2 if ch % 2 == 0 else 1
        for e in range(8):
            if density == 1 and e % 2 == 1 and rng.random() < 0.6:
                continue
            tt0 = t0 + e * BEAT / 2 + (swing if e % 2 else 0)
            v = (0.9 if e % 2 == 0 else 0.55) * (0.85 + 0.3 * rng.random())
            drums.add(hat(v), tt0, 0.05 * fade, pan=0.35)
        if ch % 3 == 1:
            for e in range(16):
                drums.add(shaker(0.6 + 0.4 * (e % 2 == 0)), t0 + e * BEAT / 4, 0.022 * fade, pan=-0.4)

    # sparkle arpeggio in alternating chapters and the outro
    if (not intro and not card and ch % 2 == 1) or outro:
        seq = [notes[2] + 12, notes[3] + 12, notes[4] + 12, notes[3] + 12]
        for e in range(8):
            if e in (3, 7) and b % 2:
                continue
            arp.add(pluck(mtof(seq[e % 4]), 0.8 if e % 2 == 0 else 0.55), t0 + e * BEAT / 2 + (0.03 if e % 2 else 0), 0.07 * fade, pan=0.45 if e % 2 else -0.45)

# final chord ring-out
last = PROG['A'][0][0]
for i, n in enumerate(last[1:]):
    keys.add(epiano(mtof(n), 2.5, 0.8), DUR - 3.2 + i * 0.02, 0.15, pan=-0.3 + i * 0.15)

# ---------------------------------------------------------------- mix
dry = keys.st() + pads.st() + arp.st()
irL, irR = reverb_ir()
send = keys.st() * 0.5 + pads.st() * 0.6 + arp.st() * 0.9 + drums.st() * 0.12
wet = np.stack([conv_ola(send[0], irL), conv_ola(send[1], irR)])

# gentle sidechain from the kick grid
duck = np.ones(N)
for b in range(nbars):
    t0 = b * BAR
    if mode_at(t0 + BAR / 2) in ('intro', 'chapter') or t0 > DUR:
        continue
    for beat in (0, 2):
        i0 = int((t0 + beat * BEAT) * SR)
        seg = 1 - 0.28 * np.exp(-np.arange(int(0.35 * SR)) / (0.09 * SR))
        n = min(len(seg), N - i0)
        if n > 0:
            duck[i0:i0 + n] = np.minimum(duck[i0:i0 + n], seg[:n])

music = (dry + wet * 0.34) * duck + low.st() + drums.st()
music = np.stack([fft_filter(music[0], hp(30, 2)), fft_filter(music[1], hp(30, 2))])
# fade in/out
fi = np.minimum(1, np.arange(N) / (1.5 * SR))
fo = np.clip((DUR + 0.2 - np.arange(N) / SR) / 3.0, 0, 1)
music *= fi * fo
music = np.tanh(music * 1.1) / 1.1

# ---------------------------------------------------------------- sfx
sfx = Bus()


def s_click():
    t = tt(0.05)
    tick = np.sin(2 * np.pi * 2300 * t) * np.exp(-t * 180)
    tr = fft_filter(noise(0.05), hp(3500)) * np.exp(-t * 400) * 0.6
    thump = np.sin(2 * np.pi * 180 * t) * np.exp(-t * 90) * 0.5
    return tick * 0.5 + tr + thump


def s_key():
    t = tt(0.035)
    return fft_filter(noise(0.035), bp(2800 + 900 * rng.random(), 0.9)) * np.exp(-t * 220)


def s_whoosh():
    d = 0.9
    t = tt(d)
    n = noise(d)
    out = np.zeros_like(n)
    # crude sweep: sum of band-passed layers with moving envelopes
    for k, fc in enumerate((350, 700, 1400, 2800, 5000)):
        band = fft_filter(n, bp(fc, 0.7))
        c = 0.15 + k * 0.14
        out += band * np.exp(-((t / d - c) / 0.18) ** 2)
    return out * np.sin(np.pi * np.clip(t / d, 0, 1))


for c in cues['sfx']:
    k = c['kind']
    if k == 'click':
        sfx.add(s_click(), c['t'], 0.22, pan=0.1)
    elif k == 'key':
        sfx.add(s_key(), c['t'], 0.05 * (0.7 + 0.6 * rng.random()), pan=0.15)
    elif k == 'whoosh':
        sfx.add(s_whoosh(), c['t'] - 0.25, 0.10)
fx = sfx.st()


def write(path, x):
    x = x[:, : int((DUR + 0.05) * SR)]
    peak = np.max(np.abs(x))
    if peak > 0.99:
        x = x * (0.99 / peak)
    pcm = (np.clip(x, -1, 1) * 32767).astype('<i2').T.copy()
    import wave

    with wave.open(path, 'wb') as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())


write(sys.argv[2], music * 0.6)
write(sys.argv[3], fx)
print(f'music + sfx stems, {DUR:.1f}s')
