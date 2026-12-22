// Local static server that mimics GitHub Pages: the app is served from /v60/.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml' };
export function serve(root, port = 0) {
  const srv = createServer(async (q, r) => {
    let p = decodeURIComponent(new URL(q.url, 'http://x').pathname);
    if (!p.startsWith('/v60/')) { r.writeHead(p === '/v60' || p === '/' ? 302 : 404, { location: '/v60/' }); r.end(); return; }
    p = normalize(p.slice(5)) || '.'; if (p === '.' || p.endsWith('/')) p = 'index.html';
    if (p.startsWith('..')) { r.writeHead(404); r.end(); return; }
    try { const b = await readFile(join(srv.root, p)); r.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream', 'cache-control': 'max-age=600' }); r.end(b); } catch { r.writeHead(404); r.end('not found'); }
  });
  srv.root = root;
  return new Promise((ok) => srv.listen(port, '127.0.0.1', () => ok(srv)));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { await serve(fileURLToPath(new URL('..', import.meta.url)), 8060); console.log('http://localhost:8060/v60/'); }
