// Part 5 (TikTok) assets, from assets-src/tiktok.html (1080x1920):
//   tt-NN.jpg        covers of the client's past TikTok videos (capture/seed-tiktok.mjs)
//   tt-frame-N.png   frames of the vertical video the tutorial attaches (tt-video.mp4, built below)
//   tt-geral.jpg     a 9:16 image for the Geral example
// Then ffmpeg turns the frames into tt-video.mp4 (1080x1920, 16 s, slow push-in per frame).
import { chromium } from 'playwright';
import path from 'node:path';
import { mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, '.work', 'assets');
mkdirSync(out, { recursive: true });

const THEMES = {
  cream: {},
  terra: { '--bg': '#c4622d', '--glow': '#e8a33d', '--kc': '#f6ecdf', '--hc': '#f6ecdf', '--ec': '#3b2418', '--crema': '#5a3220' },
  coffee: { '--bg': '#3b2418', '--glow': '#7a4a2c', '--kc': '#e8a33d', '--hc': '#f6ecdf', '--ec': '#e8a33d' },
  sage: { '--bg': '#dfe3cf', '--glow': '#f6ecdf', '--kc': '#5f6e45', '--ec': '#c4622d' },
};
const BEANS = [
  [120, 1500, -30], [860, 1380, 25], [700, 1620, 70], [240, 1700, 10], [930, 700, -50], [60, 980, 40],
];

// [file, theme, kick, headline html, sub, extra css vars]
const covers = [
  ['tt-01.jpg', 'terra', 'Receita', 'Cold brew de <em>laranja</em>', 'Em 3 passos.'],
  ['tt-02.jpg', 'cream', 'Bastidores', 'Um dia na <em>torrefação</em>', null, { '--dy': '900px' }],
  ['tt-03.jpg', 'coffee', 'POV', 'Você pediu o <em>último</em> pão de queijo'],
  ['tt-04.jpg', 'sage', 'Barista ensina', 'Latte art em <em>30 segundos</em>'],
  ['tt-05.jpg', 'cream', 'Novidade', 'Mocha de <em>avelã</em>', 'Só no inverno.'],
  ['tt-06.jpg', 'terra', 'Teste cego', 'Coado ou <em>espresso?</em>'],
  ['tt-07.jpg', 'coffee', 'Equipe', 'Conheça a <em>Ju</em>', 'Nossa barista há 4 anos.'],
  ['tt-08.jpg', 'sage', 'Dica', 'Como guardar <em>café em casa</em>'],
  ['tt-09.jpg', 'cream', 'ASMR', 'Moendo os <em>grãos</em>', null, { '--dy': '760px', '--ds': '700px' }],
  ['tt-10.jpg', 'terra', 'Ranking', 'Os 3 mais <em>pedidos</em>'],
  ['tt-11.jpg', 'coffee', 'Bastidores', 'A fornada das <em>6h</em>'],
  ['tt-12.jpg', 'sage', 'Responda rápido', 'Doce ou <em>salgado?</em>'],
  ['tt-13.jpg', 'cream', 'Receita', 'Café <em>gelado</em> de casa'],
  ['tt-14.jpg', 'terra', 'Trend', 'Pedindo café em <em>3 sotaques</em>'],
  ['tt-15.jpg', 'coffee', 'Origem', 'De onde vem o <em>nosso grão</em>'],
  ['tt-16.jpg', 'sage', 'Fidelidade', 'O 11º café é <em>presente</em>'],
];
// The vertical video the tutorial posts: "Do grão à xícara" in four beats.
const frames = [
  ['tt-frame-1.png', 'coffee', 'Do grão', 'à <em>xícara</em>', null, { '--dy': '1000px' }],
  ['tt-frame-2.png', 'sage', '1. Torra', 'Toda <em>semana</em>, aqui mesmo'],
  ['tt-frame-3.png', 'cream', '2. Moagem', 'Na hora de <em>passar</em>', null, { '--dy': '760px', '--ds': '720px' }],
  ['tt-frame-4.png', 'terra', '3. Sua xícara', 'Vem <em>provar</em>', 'Rua das Flores, 120.'],
];
const geral = ['tt-geral.jpg', 'cream', 'Para o WhatsApp', 'Cardápio de <em>inverno</em>', 'Chegou! Peça pelo link.'];

const b = await chromium.launch({ channel: 'chrome' });
const p = await b.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
await p.goto(pathToFileURL(path.join(root, 'assets-src', 'tiktok.html')).href);
await p.evaluate(() => document.fonts.ready);

async function render([file, theme, kick, h, sub, vars = {}], i) {
  await p.evaluate(
    ({ css, kick, h, sub, beans, num }) => {
      const v = document.getElementById('v');
      v.removeAttribute('style');
      for (const [k, val] of Object.entries(css)) v.style.setProperty(k, val);
      v.querySelector('.kick').textContent = kick;
      v.querySelector('.h').innerHTML = h;
      v.querySelector('.sub').textContent = sub || '';
      v.querySelector('.num').textContent = num || '';
      v.querySelector('.beans').innerHTML = beans
        .map(([x, y, r]) => `<i style="left:${x}px;top:${y}px;transform:rotate(${r}deg)"></i>`)
        .join('');
    },
    {
      css: { ...THEMES[theme], ...vars },
      kick,
      h,
      sub,
      beans: BEANS.slice(0, 3 + (i % 4)).map(([x, y, r]) => [x, y + ((i * 37) % 90), r + i * 11]),
      num: null,
    },
  );
  const opts = file.endsWith('.png') ? { type: 'png' } : { type: 'jpeg', quality: 88 };
  await p.locator('#v').screenshot({ path: path.join(out, file), ...opts });
}
let i = 0;
for (const c of [...covers, ...frames, geral]) await render(c, i++);
await b.close();

// 4 frames x 4 s, each pushing in slowly, with 0.5 s crossfades.
const inputs = frames.flatMap(([f]) => ['-loop', '1', '-t', '4.5', '-i', path.join(out, f)]);
const push = (n) =>
  `[${n}:v]scale=1188:2112,zoompan=z='min(zoom+0.0009,1.1)':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=135:s=1080x1920:fps=30,setsar=1[v${n}]`;
const fade = '[v0][v1]xfade=duration=0.5:offset=4[a];[a][v2]xfade=duration=0.5:offset=8[b];[b][v3]xfade=duration=0.5:offset=12,format=yuv420p[out]';
execFileSync('ffmpeg', [
  '-y', '-v', 'error', ...inputs,
  '-f', 'lavfi', '-t', '16.5', '-i', 'anullsrc=r=44100:cl=stereo',
  '-filter_complex', [0, 1, 2, 3].map(push).join(';') + ';' + fade,
  '-map', '[out]', '-map', '4:a', '-c:v', 'libx264', '-preset', 'medium', '-crf', '22', '-c:a', 'aac', '-shortest',
  '-movflags', '+faststart', path.join(out, 'tt-video.mp4'),
]);
console.log('assets ->', out);
