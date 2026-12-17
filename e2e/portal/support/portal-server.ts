/**
 * Serves the built portal and forwards `/__api` to the API under test, so the
 * browser talks to one origin and can never reach any other API.
 */
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { PORT as API_PORT } from '../../api/support/config';

export const PORTAL_PORT = 4300;
export const PORTAL_URL = `http://127.0.0.1:${PORTAL_PORT}`;

const DIST = resolve(__dirname, '../../../dist/portal/browser');
const BUILT_API_URL = 'http://localhost:3000';
const TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
};

let requests = 0;

export async function startPortal() {
  const server = createServer((req, res) => {
    const url = req.url ?? '/';
    if (url.startsWith('/__api/')) {
      requests++;
      const upstream = request(
        {
          host: '127.0.0.1',
          port: API_PORT,
          path: url.slice('/__api'.length),
          method: req.method,
          headers: {
            ...req.headers,
            // One address per request, so rate limits do not apply.
            'x-forwarded-for': `11.0.${(requests >> 8) & 255}.${requests & 255}`,
          },
        },
        (reply) => {
          res.writeHead(reply.statusCode ?? 502, reply.headers);
          reply.pipe(res);
        },
      );
      upstream.on('error', () => res.writeHead(502).end());
      req.pipe(upstream);
      return;
    }
    let file = join(DIST, decodeURIComponent(url.split('?')[0] ?? '/'));
    if (
      !file.startsWith(DIST) ||
      !existsSync(file) ||
      statSync(file).isDirectory()
    ) {
      file = join(DIST, 'index.html');
    }
    res.writeHead(200, {
      'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
    });
    if (file.endsWith('.js')) {
      res.end(
        readFileSync(file, 'utf8').replaceAll(
          BUILT_API_URL,
          `${PORTAL_URL}/__api`,
        ),
      );
    } else {
      createReadStream(file).pipe(res);
    }
  });
  await new Promise<void>((done, failed) =>
    server.once('error', failed).listen(PORTAL_PORT, '127.0.0.1', done),
  );
  return server;
}
