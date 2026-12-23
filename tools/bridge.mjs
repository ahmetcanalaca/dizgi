import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import {
  apiBase, boundedJson, BRIDGE_ORIGIN, endpointFor, IMAGE_ACTION, imageData, imageRequest, isApiKey,
  MAX_IMAGE_JSON, modelIds, replyText, supportsAction,
} from '../src/connection.mjs';

const uiOrigin = new URL(BRIDGE_ORIGIN);
const routes = /^\/([a-z-]+)\/(models|chat\/completions|images\/generations)$/;
const maxRequest = 256 * 1024;
const maxResponse = 2 * 1024 * 1024;

function allowedOrigin(value) {
  const url = new URL(value);
  if (url.username || url.password || value !== url.origin ||
      (url.protocol !== 'https:' &&
       !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)))) {
    throw new Error('Köprü için protokol ve alan adından oluşan tam site kökenini girin.');
  }
  return url.origin;
}

function send(response, status, data) {
  if (response.destroyed) return;
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(data));
}

function sanitizeRequest(data) {
  if (!data || typeof data.model !== 'string' || !data.model.trim() || data.model.length > 160 ||
      !Array.isArray(data.messages) || data.messages.length !== 2 ||
      !data.messages.every((message, index) =>
        message && message.role === ['system', 'user'][index] &&
        typeof message.content === 'string' && message.content.length <= 42000)) {
    throw new Error('Geçersiz sohbet isteği.');
  }
  return {
    model: data.model,
    messages: data.messages.map(({ role, content }) => ({ role, content })),
    stream: false,
  };
}

export function createBridge({ origins, upstreams, cloudImageUrl, fetchUpstream = fetch }) {
  const acceptedOrigins = new Set(origins.map(allowedOrigin));
  if (!acceptedOrigins.size) throw new Error('En az bir --origin değeri gerekli.');
  const targets = new Map(Object.entries(upstreams).map(([provider, url]) => [provider, apiBase(provider, url)]));
  const cloudImage = cloudImageUrl && apiBase('foundry-cloud', cloudImageUrl);
  if (!targets.size && !cloudImage) throw new Error('En az bir AI sunucusu yapılandırılmalı.');
  const pending = new Set();
  const server = createServer({ headersTimeout: 10000, requestTimeout: 20000 }, async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Vary', 'Origin, Access-Control-Request-Method, Access-Control-Request-Headers');
    const origin = request.headers.origin;
    if (request.headers.host !== `${uiOrigin.hostname}:${server.address().port}` || !acceptedOrigins.has(origin)) {
      send(response, 403, { error: 'Bu site köprü için izinli değil.' });
      return;
    }
    response.setHeader('Access-Control-Allow-Origin', origin);
    const match = routes.exec(request.url);
    if (!match || !supportsAction(match[1], match[2])) {
      send(response, 404, { error: 'Desteklenmeyen köprü yolu.' });
      return;
    }
    const [, provider, action] = match;
    const image = action === IMAGE_ACTION;
    const method = action === 'models' ? 'GET' : 'POST';
    const base = (image && provider === 'foundry-cloud' && cloudImage) || targets.get(provider);
    if (!base) {
      send(response, 404, { error: 'Bu sağlayıcı köprüde yapılandırılmamış.' });
      return;
    }
    if (request.method === 'OPTIONS') {
      if (request.headers['access-control-request-method'] !== method) {
        send(response, 405, { error: 'Geçersiz ön istek yöntemi.' });
        return;
      }
      response.setHeader('Access-Control-Allow-Methods', method);
      response.setHeader('Access-Control-Allow-Headers', 'content-type, api-key, x-dizgi-bridge, x-dizgi-target');
      if (request.headers['access-control-request-private-network'] === 'true') {
        response.setHeader('Access-Control-Allow-Private-Network', 'true');
      }
      response.writeHead(204).end();
      return;
    }
    if (request.method !== method || request.headers['x-dizgi-bridge'] !== '1' ||
        request.headers['x-dizgi-target'] !== base) {
      send(response, 400, { error: 'Adres köprü yapılandırmasıyla aynı değil veya istek desteklenmiyor.' });
      return;
    }
    const headers = { Accept: 'application/json' };
    if (provider === 'foundry-cloud') {
      const key = request.headers['api-key'];
      if (!isApiKey(key)) {
        send(response, 400, { error: 'Geçerli bir API anahtarı girin.' });
        return;
      }
      headers['api-key'] = key;
    }
    if (pending.size >= 4) {
      send(response, 429, { error: 'Köprü meşgul. Bir isteğin tamamlanmasını bekleyin.' });
      return;
    }
    const abort = new AbortController();
    response.once('close', () => abort.abort());
    const timeout = setTimeout(() => abort.abort(), image ? 300000 : 115000);
    pending.add(abort);
    try {
      let body, target;
      if (method === 'POST') {
        if (request.headers['content-type']?.split(';')[0] !== 'application/json') {
          send(response, 415, { error: 'JSON gövdesi gerekli.' });
          return;
        }
        try {
          const input = await boundedJson(request, maxRequest);
          body = JSON.stringify(image ? imageRequest(provider, input) : sanitizeRequest(input));
          target = endpointFor(base, provider, action, input?.model);
        } catch {
          send(response, 400, { error: 'Geçersiz veya fazla büyük sohbet isteği.' });
          return;
        }
        headers['Content-Type'] = 'application/json';
      }
      const upstream = await fetchUpstream(target ?? endpointFor(base, provider, action), {
        method, headers, body, redirect: 'error', signal: abort.signal,
      });
      if (!upstream.ok) {
        await upstream.body?.cancel();
        send(response, upstream.status, { error: `Sağlayıcı isteği reddetti (HTTP ${upstream.status}).` });
        return;
      }
      const result = await boundedJson(upstream.body, image ? MAX_IMAGE_JSON : maxResponse);
      if (image) send(response, 200, { data: [{ b64_json: imageData(result).base64 }] });
      else if (action === 'models') send(response, 200, { data: modelIds(result).map(id => ({ id })) });
      else {
        const reason = result?.choices?.[0]?.finish_reason;
        const incomplete = ['length', 'content_filter'].includes(reason) ? { finish_reason: reason } : {};
        send(response, 200, { choices: [{ message: { content: replyText(result) }, ...incomplete }] });
      }
    } catch {
      send(response, abort.signal.aborted ? 504 : 502, {
        error: abort.signal.aborted ? 'AI sunucusu zamanında yanıt vermedi.' : 'Yapılandırılan AI sunucusundan geçerli yanıt alınamadı.',
      });
    } finally {
      clearTimeout(timeout);
      pending.delete(abort);
    }
  });
  return server;
}

function start() {
  const { values } = parseArgs({
    options: {
      origin: { type: 'string', multiple: true },
      'foundry-local': { type: 'string' },
      'foundry-cloud': { type: 'string' },
      'foundry-image': { type: 'string' },
      'local-ai': { type: 'string' },
      'local-image': { type: 'string' },
      'stable-diffusion': { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log('node kopru.mjs --origin <site-origin> [--foundry-local <url>] [--local-ai <url>] [--foundry-cloud <url>] [--foundry-image <url>] [--local-image <url>] [--stable-diffusion <url>]');
    return;
  }
  const upstreams = Object.fromEntries(
    ['foundry-local', 'foundry-cloud', 'local-ai', 'local-image', 'stable-diffusion'].filter(key => values[key]).map(key => [key, values[key]]),
  );
  const server = createBridge({ origins: values.origin ?? [], upstreams, cloudImageUrl: values['foundry-image'] });
  server.once('error', () => {
    console.error('Köprü başlatılamadı: 18473 portunun boş olduğundan emin olun.');
    process.exitCode = 1;
  });
  server.listen(Number(uiOrigin.port), uiOrigin.hostname, () => {
    console.log(`Dizgi AI köprüsü ${BRIDGE_ORIGIN} adresinde. Durdurmak için Ctrl+C.`);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    start();
  } catch (error) {
    console.error(`Köprü yapılandırılamadı: ${error.message}`);
    process.exitCode = 1;
  }
}
