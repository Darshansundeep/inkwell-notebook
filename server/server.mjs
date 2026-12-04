// Local test server for Inkwell. Serves the web app to devices on your Wi-Fi.
// Not needed for the installed app: releases are hosted on GitHub Pages and the app
// talks to your AI models directly.
//
//   node server/server.mjs            (PORT=8790 by default)

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const WEB_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');
const PORT = +(process.env.PORT || 8790);
const HOST = process.env.HOST || '0.0.0.0'; // the Spark deploy uses 127.0.0.1 behind tailscale serve
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json',
};

http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
  let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.resolve(WEB_DIR, '.' + rel);
  if (!file.startsWith(WEB_DIR + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(data);
  });
}).listen(PORT, HOST, () => {
  const ips = Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal).map(i => i.address);
  console.log('\n  Inkwell (local test server)\n');
  console.log(`  On this Mac:   http://localhost:${PORT}`);
  for (const ip of ips) console.log(`  On your iPad:  http://${ip}:${PORT}`);
  console.log('');
});
