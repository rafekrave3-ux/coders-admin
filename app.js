// Coders admin panel — separate standalone site.
//
// Serves the admin SPA (public/) and proxies /api/* to the main Coders
// site's API, so the browser never talks cross-origin (no CORS needed on
// the main site) and the upstream base URL stays server-side configurable.
//
// Same pattern as the main site (Express app.js + api/index.js + vercel.json,
// no build step, free tiers only). Runs standalone with `npm start`
// (server.js) or as one serverless function on Vercel (api/index.js).
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Main Coders API base. Default is the live site; override per environment.
const MAIN_API_BASE = (process.env.MAIN_API_BASE || 'https://coders-rho.vercel.app').replace(/\/$/, '');

const app = express();
app.use(express.json({ limit: '12mb' }));
app.use((req, res, next) => { res.setHeader('X-Content-Type-Options', 'nosniff'); next(); });

// ---- /api proxy -> main site (pass auth + body through, stream the reply) ----
app.use('/api', async (req, res) => {
  try {
    const upstream = MAIN_API_BASE + req.originalUrl;
    const headers = { 'Content-Type': 'application/json' };
    if (req.get('authorization')) headers.Authorization = req.get('authorization');
    // Forward the real client IP so the main site's per-IP rate limit
    // applies per admin, not per proxy.
    const fwd = req.get('x-forwarded-for');
    headers['X-Forwarded-For'] = fwd ? `${fwd}, ${req.ip}` : req.ip;
    const init = { method: req.method, headers };
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.body && Object.keys(req.body).length) {
      init.body = JSON.stringify(req.body);
    }
    const up = await fetch(upstream, init);
    const text = await up.text();
    res.status(up.status);
    const ct = up.headers.get('content-type') || '';
    res.setHeader('Content-Type', ct.includes('json') ? 'application/json' : 'text/plain');
    res.send(text);
  } catch (e) {
    console.error('[proxy]', e.message);
    res.status(502).json({ error: 'could not reach the main Coders site' });
  }
});

app.get('/api-health', (req, res) => res.json({ ok: true, upstream: MAIN_API_BASE }));

app.use(express.static(path.join(__dirname, 'public')));
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

export default app;
