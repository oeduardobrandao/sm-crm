// Stand-in for the media-proxy worker + R2 during local capture.
// PUT /<encodeURIComponent(r2Key)> stores the body; GET serves it (query ignored).
// Edge functions point here through MEDIA_WORKER_URL=http://localhost:8787.
//   node capture/media-server.mjs
import http from 'node:http';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { ROOT } from './lib.mjs';

const DIR = path.join(ROOT, '.work', 'media');
const PORT = Number(process.env.MEDIA_PORT || 8787);
const DELAY = Number(process.env.MEDIA_PUT_DELAY_MS || 0);
const TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', mp4: 'video/mp4' };
mkdirSync(DIR, { recursive: true });

const cors = (req) => {
  const o = req.headers.origin || '';
  return {
    'Access-Control-Allow-Origin': /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(o) ? o : 'http://localhost:5173',
    'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'content-type',
    Vary: 'Origin',
  };
};
const keyOf = (req) => {
  const k = decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1));
  if (k.includes('..')) throw new Error('bad key');
  return k;
};

http
  .createServer((req, res) => {
    try {
      if (req.method === 'OPTIONS') return res.writeHead(204, cors(req)).end();
      const key = keyOf(req);
      const file = path.join(DIR, key);
      if (req.method === 'PUT') {
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
          mkdirSync(path.dirname(file), { recursive: true });
          writeFileSync(file, Buffer.concat(chunks));
          setTimeout(() => res.writeHead(200, cors(req)).end(), DELAY);
        });
        return;
      }
      if (req.method === 'GET' || req.method === 'HEAD') {
        if (!existsSync(file)) return res.writeHead(404, cors(req)).end();
        const ext = key.split('.').pop().toLowerCase();
        res.writeHead(200, { ...cors(req), 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' });
        return res.end(req.method === 'HEAD' ? undefined : readFileSync(file));
      }
      res.writeHead(405, cors(req)).end();
    } catch (e) {
      res.writeHead(400).end(String(e.message));
    }
  })
  .listen(PORT, () => console.log(`media server on :${PORT} -> ${DIR}`));
