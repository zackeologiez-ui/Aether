// Tiny zero-dependency web server for Railway (or any Node host).
// Serves index.html for every route; Railway provides the PORT variable.
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const PORT = process.env.PORT || 3000;
const page = fs.readFileSync(path.join(__dirname, 'index.html'));
const pageGz = zlib.gzipSync(page);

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

http.createServer((req, res) => {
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
