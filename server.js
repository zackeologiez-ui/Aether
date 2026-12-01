// Tiny zero-dependency web server for Railway (or any Node host).
// Serves index.html for every route; Railway provides the PORT variable.
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const PORT = process.env.PORT || 3000;
const page = fs.readFileSync(path.join(__dirname, 'index.html'));
const pageGz = zlib.gzipSync(page);

// AetherSearch logo: a glowing Æ shooting toward a small globe (used as the browser-tab and Google icon).
const FAVICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><defs><linearGradient id="g" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#8B5CF6"/><stop offset="1" stop-color="#22E4FF"/></linearGradient><radialGradient id="a" cx=".77" cy=".23" r=".75"><stop offset="0" stop-color="#22E4FF" stop-opacity=".6"/><stop offset=".35" stop-color="#8B5CF6" stop-opacity=".28"/><stop offset="1" stop-color="#0A0A0F" stop-opacity="0"/></radialGradient></defs><rect width="48" height="48" rx="12" fill="#0A0A0F"/><rect width="48" height="48" rx="12" fill="url(#a)"/><g fill="none" stroke="#22E4FF" stroke-width="1.4"><circle cx="37" cy="11" r="6.5" fill="#0A0A0F" fill-opacity=".55"/><ellipse cx="37" cy="11" rx="2.7" ry="6.5"/><path d="M30.5 11h13"/></g><g fill="none" stroke="url(#g)" stroke-linecap="round" stroke-linejoin="round"><path d="M2 31l5-5M3 40l3-3M13 47l3-3" stroke-width="1.5" opacity=".75"/><path d="M8.5 41 21 16v25M14.2 31H28M21 16h8.5M21 41h11" stroke-width="4.2"/></g></svg>';

const headers = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-cache',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'geolocation=(self), camera=(), microphone=()',
  'X-Frame-Options': 'SAMEORIGIN'
};

// Public Firebase web-app settings, read from Railway environment variables.
// These values are designed to be public — your data is protected by Firestore security rules (see firestore.rules).
const env = k => (process.env[k] || '').trim();
const firebaseConfig = {
  apiKey: env('FIREBASE_API_KEY'),
  authDomain: env('FIREBASE_AUTH_DOMAIN'),
  projectId: env('FIREBASE_PROJECT_ID'),
  appId: env('FIREBASE_APP_ID'),
  storageBucket: env('FIREBASE_STORAGE_BUCKET') || undefined,
  messagingSenderId: env('FIREBASE_MESSAGING_SENDER_ID') || undefined
};
const firebaseOk = firebaseConfig.apiKey && firebaseConfig.authDomain && firebaseConfig.projectId && firebaseConfig.appId;
if (!firebaseOk) console.warn('Firebase not configured — set FIREBASE_API_KEY, FIREBASE_AUTH_DOMAIN, FIREBASE_PROJECT_ID and FIREBASE_APP_ID to enable accounts.');
// Which sign-in buttons to show, e.g. AUTH_PROVIDERS=google,github,microsoft,yahoo (default: google).
// Switch each one on in Firebase → Authentication → Sign-in method before listing it here.
const ALLOWED_PROVIDERS = ['google', 'github', 'microsoft', 'yahoo'];
const providers = (env('AUTH_PROVIDERS') || 'google').toLowerCase().split(/[\s,]+/).filter(p => ALLOWED_PROVIDERS.includes(p));
const configJs = 'window.AETHER_CONFIG = ' + JSON.stringify(firebaseOk ? { firebase: firebaseConfig, providers } : {}).replace(/</g, '\\u003c') + ';\n';

// ---------- Real web results (like Google) ----------
// Free keys, no credit card: TAVILY_API_KEY (tavily.com, 1,000 searches/month) and/or SERPER_API_KEY (serper.dev, 2,500 Google searches).
// Keys stay on the server — the browser only ever talks to /api/web. Results are cached so repeat searches don't use up the free allowance.
const SERPER_KEY = env('SERPER_API_KEY'), TAVILY_KEY = env('TAVILY_API_KEY');
const webCache = new Map(), WEB_TTL = 6 * 3600e3, ipHits = new Map();
if (!SERPER_KEY && !TAVILY_KEY) console.warn('Web results off — set TAVILY_API_KEY (free at tavily.com) to show websites from all over the web.');
const cleanResults = list => list.map(r => ({ title: String(r.title || '').slice(0, 200), url: String(r.url || ''), snippet: String(r.snippet || '').replace(/\s+/g, ' ').slice(0, 400), date: String(r.date || '').slice(0, 40) }))
  .filter(r => r.title && /^https?:\/\//.test(r.url));
async function fetchWeb(q) {
  if (SERPER_KEY) {
    try {
      const r = await fetch('https://google.serper.dev/search', { method: 'POST', headers: { 'X-API-KEY': SERPER_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ q, num: 10, gl: 'gb', hl: 'en' }), signal: AbortSignal.timeout(8000) });
      if (r.ok) { const j = await r.json(); return { source: 'Google', results: cleanResults((j.organic || []).map(o => ({ title: o.title, url: o.link, snippet: o.snippet, date: o.date }))) }; }
      console.warn('Serper', r.status);
    } catch (e) { console.warn('Serper', e.message); }
  }
  if (TAVILY_KEY) {
    try {
      const r = await fetch('https://api.tavily.com/search', { method: 'POST', headers: { Authorization: 'Bearer ' + TAVILY_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q, max_results: 10, search_depth: 'basic' }), signal: AbortSignal.timeout(9000) });
      if (r.ok) { const j = await r.json(); return { source: 'Tavily', results: cleanResults((j.results || []).map(o => ({ title: o.title, url: o.url, snippet: o.content, date: o.published_date }))) }; }
      console.warn('Tavily', r.status);
    } catch (e) { console.warn('Tavily', e.message); }
  }
  return null;
}
async function handleWeb(req, res, query) {
  const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(JSON.stringify(obj)); };
  const q = (query.get('q') || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!q) return send(400, { ok: false, reason: 'empty' });
  if (!SERPER_KEY && !TAVILY_KEY) return send(200, { ok: false, reason: 'not-configured' });
  const key = q.toLowerCase(), hit = webCache.get(key);
  if (hit && Date.now() - hit.t < WEB_TTL) return send(200, { ok: true, cached: true, ...hit.data });
  // Simple per-visitor limit (20 new searches a minute) so nobody can burn through the free allowance.
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim(), now = Date.now();
  const recent = (ipHits.get(ip) || []).filter(t => now - t < 60e3);
  if (recent.length >= 20) return send(429, { ok: false, reason: 'slow-down' });
  recent.push(now); ipHits.set(ip, recent);
  const data = await fetchWeb(q);
  if (!data) return send(200, { ok: false, reason: 'unavailable' });
  webCache.set(key, { t: now, data });
  if (webCache.size > 2000) webCache.delete(webCache.keys().next().value);
  if (ipHits.size > 5000) ipHits.clear();
  send(200, { ok: true, ...data });
}

http.createServer((req, res) => {
  const u = new URL(req.url, 'http://local');
  if (u.pathname === '/api/web') return void handleWeb(req, res, u.searchParams).catch(() => { if (!res.headersSent) { res.writeHead(500); res.end('{"ok":false}'); } });
  if (req.url === '/config.js') {
    res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
    return res.end(configJs);
  }
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    return res.end('ok');
  }
  if (req.url === '/robots.txt') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    return res.end('User-agent: *\nAllow: /\nSitemap: https://aethersearch.up.railway.app/sitemap.xml\n');
  }
  if (req.url === '/favicon.svg' || req.url === '/favicon.ico') {
    res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=604800' });
    return res.end(FAVICON);
  }
  if (req.url === '/sitemap.xml') {
    res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8' });
    return res.end('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://aethersearch.up.railway.app/</loc></url></urlset>\n');
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    return res.end();
  }
  const gzip = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  const body = gzip ? pageGz : page;
  res.writeHead(200, { ...headers, ...(gzip ? { 'Content-Encoding': 'gzip' } : {}), 'Content-Length': body.length, Vary: 'Accept-Encoding' });
  res.end(req.method === 'HEAD' ? undefined : body);
}).listen(PORT, () => console.log(`Aether running on port ${PORT}`));
