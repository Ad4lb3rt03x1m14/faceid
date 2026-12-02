import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { AppError, AzureFace, MAX_IMAGE_BYTES, identify, imageType, loadConfig, loadReferences } from './face.mjs';
import { openInEdge } from './edge.mjs';

const version = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version;

const publicDir = fileURLToPath(new URL('../public/', import.meta.url));
const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']]
]);
function json(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
}
async function readImage(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_IMAGE_BYTES) throw new AppError(413, 'IMAGE_SIZE', 'A imagem excede 6 MB.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export function createApp(config, azure = new AzureFace(config)) {
  let busy = false;
  return http.createServer({ requestTimeout: 30000, headersTimeout: 10000 }, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob:; media-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=()');
    const expectedHost = `127.0.0.1:${config.port}`;
    const origin = `http://${expectedHost}`;
    try {
      if (req.headers.host !== expectedHost) throw new AppError(403, 'HOST', `Acesse ${origin}.`);
      if (req.method === 'GET' && assets.has(req.url)) {
        const [file, type] = assets.get(req.url);
        const bytes = await readFile(path.join(publicDir, file));
        res.writeHead(200, { 'Content-Type': type });
        return res.end(bytes);
      }
      if (req.method === 'GET' && req.url === '/api/health') {
        return json(res, 200, { status: 'ok', app: 'azure-face-demo', version, mode: 'azure', database: false });
      }
      if (req.method !== 'POST' || req.url !== '/api/identify') {
        return json(res, 404, { error: { code: 'NOT_FOUND', message: 'Rota não encontrada.' } });
      }
      if (req.headers.origin !== origin) throw new AppError(403, 'ORIGIN', 'Origem da requisição não permitida.');
      if (!['image/jpeg', 'image/png'].includes(req.headers['content-type'])) {
        throw new AppError(415, 'CONTENT_TYPE', 'Envie JPEG ou PNG como corpo binário.');
      }
      if (Number(req.headers['content-length']) > MAX_IMAGE_BYTES) {
        throw new AppError(413, 'IMAGE_SIZE', 'A imagem excede 6 MB.');
      }
      if (busy) throw new AppError(429, 'BUSY', 'Há uma identificação em andamento. Aguarde.');
      busy = true;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 90000);
      const onClose = () => { if (!res.writableEnded) controller.abort(); };
      res.on('close', onClose);
      try {
        const bytes = await readImage(req);
        imageType(bytes);
        const references = await loadReferences(config.referencesDir);
        const result = await identify(bytes, references, azure, config, controller.signal);
        json(res, 200, result);
      } finally {
        clearTimeout(timer);
        res.off('close', onClose);
        busy = false;
      }
    } catch (error) {
      if (res.destroyed) return;
      const known = error instanceof AppError;
      json(res, known ? error.status : 500, { error: {
        code: known ? error.code : 'INTERNAL',
        message: known ? error.message : 'Falha interna. Confira a configuração e o acesso à pasta de referências.'
      } });
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const config = loadConfig();
    const server = createApp(config);
    server.on('error', error => {
      console.error(error.code === 'EADDRINUSE' ? 'Porta ocupada. Configure PORT no .env.' : 'Não foi possível iniciar o servidor.');
      process.exitCode = 1;
    });
    server.listen(config.port, '127.0.0.1', () => {
      const url = `http://127.0.0.1:${config.port}`;
      console.log(`Azure Face demo ${version}: ${url}`);
      openInEdge(url);
    });
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
