'use strict';

const http = require('node:http');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { execFile } = require('node:child_process');
const lookup = require('./api/lookup.js');

// Serve only public assets. Server code, config and tests stay private.
const files = new Map([
  ['/index.html', 'text/html; charset=utf-8'],
  ['/naagin.css', 'text/css; charset=utf-8'],
  ['/validator.js', 'text/javascript; charset=utf-8'],
  ['/scene.js', 'text/javascript; charset=utf-8'],
  ['/assets/gmp.svg', 'image/svg+xml'],
  ['/assets/dm.woff2', 'font/woff2'],
  ['/assets/og-image.jpg', 'image/jpeg'],
  ['/assets/dm-license.txt', 'text/plain; charset=utf-8'],
  ['/assets/lucide-license.txt', 'text/plain; charset=utf-8']
]);

async function serve(req, res) {
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  const host = req.headers.host;
  if (!/^(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(host) ||
      (req.headers.origin && req.headers.origin !== 'http://' + host)) {
    return res.writeHead(403).end();
  }
  const path = req.url.split('?')[0];
  if (path === '/api/lookup') return lookup(req, res);
  if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405).end();
  const file = path === '/' ? '/index.html' : path;
  if (!files.has(file)) return res.writeHead(404).end();
  const bytes = await readFile(join(__dirname, file));
  res.writeHead(200, { 'Content-Type': files.get(file), 'Content-Length': bytes.length });
  res.end(req.method === 'HEAD' ? undefined : bytes);
}

function createServer() {
  return http.createServer({ requestTimeout: 15000, headersTimeout: 10000 }, (req, res) => {
    serve(req, res).catch(() => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });
}

module.exports = { createServer };

if (require.main === module) {
  const port = Number(process.env.PORT || 8787);
  const server = createServer();
  const open = process.platform === 'win32' && process.argv.includes('--open');
  const url = 'http://127.0.0.1:' + port + '/';
  function openPage() {
    if (open) execFile('explorer.exe', [url], () => {});
  }
  server.on('error', async err => {
    if (err.code === 'EADDRINUSE') {
      try {
        const page = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(1500) });
        if (page.ok && (await page.text()).includes('<title>Premium Validator | GG Mouse Pro 3</title>')) {
          console.log('Validator is already running at ' + url);
          return openPage();
        }
      } catch { /* Another program owns this port. */ }
    }
    console.error('Unable to start the local validator (' + err.code + '). Set PORT to a free port.');
    process.exitCode = 1;
  });
  server.listen(port, '127.0.0.1', () => {
    console.log('GG Mouse Pro Premium Validator\n' + url + '\nKeep this window open. Press Ctrl+C to stop.');
    openPage();
  });
}
