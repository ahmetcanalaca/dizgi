import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../dist/', import.meta.url));
const mime = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8',
};

export async function servePreview(port = 0, mount = '/dizgi/') {
  const server = createServer(async (request, response) => {
    try {
      const path = new URL(request.url, 'http://127.0.0.1').pathname;
      if (!path.startsWith(mount)) {
        response.writeHead(404).end();
        return;
      }
      const file = resolve(root, decodeURIComponent(path.slice(mount.length)) || 'index.html');
      const rel = relative(root, file);
      if (rel.startsWith('..') || resolve(root, rel) !== file || !['HEAD', 'GET'].includes(request.method)) {
        response.writeHead(400).end();
        return;
      }
      const info = await stat(file);
      if (!info.isFile()) {
        response.writeHead(404).end();
        return;
      }
      response.writeHead(200, {
        'Content-Type': mime[extname(file)] ?? 'application/octet-stream',
        'Content-Length': info.size,
        'X-Content-Type-Options': 'nosniff',
      });
      if (request.method === 'HEAD') response.end();
      else createReadStream(file).on('error', () => response.destroy()).pipe(response);
    } catch (error) {
      response.writeHead(error.code === 'ENOENT' ? 404 : 400).end();
    }
  });
  await new Promise((ok, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', ok);
  });
  return { server, url: new URL(mount, `http://127.0.0.1:${server.address().port}`).href };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.argv[2] ?? 4173);
  const { url } = await servePreview(port);
  console.log(url);
}
