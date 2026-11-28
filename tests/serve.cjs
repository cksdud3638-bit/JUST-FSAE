// Dependency-free local static server. Run from the repository root.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
http.createServer((req, res) => {
  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); }
  catch { res.writeHead(400).end(); return; }
  if (pathname.startsWith('/JUST-FSAE/')) pathname = pathname.slice('/JUST-FSAE'.length);
  if (pathname === '/test.html') {
    const html=fs.readFileSync(path.join(root,'index.html'),'utf8')
      .replace(/<script src="https:\/\/www.gstatic.com\/firebasejs\/[^\"]+"><\/script>/g,'')
      .replace('<script src="js/auth-config.js"></script>', '<script>const JUST_AUTH_CONFIG={teamEmail:"local-test@example.invalid"};</script>')
      .replace('</head>','<script src="tests/mock-firebase.js"></script></head>');
    res.setHeader('Content-Type','text/html; charset=utf-8');
    res.setHeader('Cache-Control','no-store');res.end(html);return;
  }
  const file = path.resolve(root, '.' + (pathname.endsWith('/') ? pathname + 'index.html' : pathname));
  if (!file.startsWith(root + path.sep) || pathname.split('/').some(p => p.startsWith('.'))) { res.writeHead(403).end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404).end(); return; }
    res.setHeader('Content-Type', ({ '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.png': 'image/png', '.css': 'text/css; charset=utf-8' })[path.extname(file)] || 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-store'); res.end(data);
  });
}).listen(Number(process.env.JUST_TEST_PORT ?? 8765), '127.0.0.1', function () {
  console.log(`Local app: http://127.0.0.1:${this.address().port}`);
});
