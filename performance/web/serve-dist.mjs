// Static server for a PRODUCTION Angular build, standing in for the reverse proxy the real deployment has: the prod
// environment files use relative `/api` and `/hubs`, so this serves `dist/<App>/browser` with SPA fallback, gzip and cache
// headers like a real host, and forwards /api and /hubs (HTTP and WebSocket upgrade) to the API.
//   node performance/web/serve-dist.mjs cinemafe/dist/CinemaUser/browser 4302 [http://localhost:5102]
// No dependencies on purpose (only Node built-ins). Imported by measure.mjs; also runnable on its own.
import http from 'node:http';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff': 'font/woff',
  '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json',
};
const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.txt', '.webmanifest', '.ttf']);

export function startServer(distDir, port, apiTarget = 'http://localhost:5102') {
  const root = path.resolve(distDir);
  const target = new URL(apiTarget);
  const gzipCache = new Map();

  function sendFile(req, res, file) {
    const ext = path.extname(file).toLowerCase();
    const hashed = /[.-][A-Za-z0-9_-]{8,}\.(js|css|woff2?|png|jpe?g|svg|webp)$/.test(file) || ext === '.woff2';
    const headers = {
      'Content-Type': TYPES[ext] ?? 'application/octet-stream',
      'Cache-Control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
    };
    const acceptsGzip = /\bgzip\b/.test(req.headers['accept-encoding'] ?? '');
    if (acceptsGzip && COMPRESSIBLE.has(ext)) {
      const stat = fs.statSync(file);
      const key = `${file}:${stat.mtimeMs}`;
      let body = gzipCache.get(key);
      if (!body) {
        body = zlib.gzipSync(fs.readFileSync(file), { level: 6 });
        gzipCache.set(key, body);
      }
      res.writeHead(200, { ...headers, 'Content-Encoding': 'gzip', 'Content-Length': body.length, Vary: 'Accept-Encoding' });
      res.end(req.method === 'HEAD' ? undefined : body);
      return;
    }
    const stat = fs.statSync(file);
    res.writeHead(200, { ...headers, 'Content-Length': stat.size });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(file).pipe(res);
  }

  // The production environment files set apiUrl to '/api' and the generated clients append '/api/<Controller>/<Action>', so the
  // browser asks for '/api/api/...'. The repo ships no reverse-proxy config, so this server plays that role the way an
  // `location /api/ { proxy_pass http://api/; }` would: one leading '/api' is stripped before the request reaches the API.
  const upstreamPath = (url) => (url.startsWith('/api/api/') ? url.slice(4) : url);

  function proxy(req, res) {
    const upstream = http.request(
      { host: target.hostname, port: target.port || 80, method: req.method, path: upstreamPath(req.url), headers: { ...req.headers, host: target.host } },
      (up) => {
        res.writeHead(up.statusCode ?? 502, up.headers);
        up.pipe(res);
      },
    );
    upstream.on('error', () => {
      res.writeHead(502);
      res.end('API unreachable');
    });
    req.pipe(upstream);
  }

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname.startsWith('/api') || url.pathname.startsWith('/hubs')) {
      proxy(req, res);
      return;
    }
    let file = path.join(root, decodeURIComponent(url.pathname));
    if (!file.startsWith(root)) {
      res.writeHead(403);
      res.end();
      return;
    }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      // A request with a file extension that does not exist is a real 404; anything else is an SPA route.
      if (path.extname(url.pathname) && url.pathname !== '/') {
        res.writeHead(404);
        res.end();
        return;
      }
      file = path.join(root, 'index.html');
    }
    sendFile(req, res, file);
  });

  server.on('upgrade', (req, socket, head) => {
    const upstream = net.connect(Number(target.port || 80), target.hostname, () => {
      const lines = Object.entries(req.headers).map(([k, v]) => `${k}: ${k.toLowerCase() === 'host' ? target.host : v}`);
      upstream.write(`${req.method} ${upstreamPath(req.url)} HTTP/1.1\r\n${lines.join('\r\n')}\r\n\r\n`);
      if (head?.length) {
        upstream.write(head);
      }
      socket.pipe(upstream);
      upstream.pipe(socket);
    });
    upstream.on('error', () => socket.destroy());
    socket.on('error', () => upstream.destroy());
  });

  return new Promise((resolve) => server.listen(port, () => resolve(server)));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , dist, port, api] = process.argv;
  if (!dist || !port) {
    console.error('usage: node serve-dist.mjs <distDir> <port> [apiUrl]');
    process.exit(2);
  }
  await startServer(dist, Number(port), api);
  console.log(`serving ${dist} on http://localhost:${port} (api -> ${api ?? 'http://localhost:5102'})`);
}
