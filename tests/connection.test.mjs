import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { apiBase, imageData, imageRequest, requestBody } from '../src/connection.mjs';
import { createBridge } from '../tools/bridge.mjs';

const pages = 'https://dizgi-test.github.io';
const cloud = 'https://dizgi-sample.services.ai.azure.com/openai/v1';
const local = 'http://127.0.0.1:5272/v1';

test('normalizes the provider API base and rejects unrelated destinations', () => {
  assert.equal(apiBase('foundry-cloud', 'https://dizgi-sample.openai.azure.com'), 'https://dizgi-sample.openai.azure.com/openai/v1');
  assert.equal(apiBase('foundry-local', `${local}/`), local);
  assert.throws(() => apiBase('foundry-cloud', 'https://evil.example/openai/v1'));
  assert.throws(() => apiBase('foundry-cloud', `${cloud}?redirect=1`));
  assert.throws(() => apiBase('foundry-local', 'http://192.0.2.1:5272/v1'));
  assert.throws(() => apiBase('local-ai', 'http://127.0.0.1:18473/v1'));
});

test('the document is sent only when deliberately included', () => {
  assert.equal(requestBody('model', 'Soru').messages[1].content, 'Soru');
  assert.equal(requestBody('model', 'Soru', { path: 'chapters/main.tex', first: 5, last: 7, text: 'Belge metni' }).messages[1].content,
    'Soru\n\nLaTeX kaynağı (chapters/main.tex:5–7):\nBelge metni');
});

test('text tools distinguish proofreading, paraphrase, and the requested target language', () => {
  const prompt = String.raw`Metin ve \cite{ref}.`;
  for (const [mode, pattern] of [
    ['correct', /spelling, grammar/], ['paraphrase', /fresh wording/], ['translate', /"Deutsch"/],
  ]) {
    const body = requestBody('writing-model', prompt, undefined, mode, 'Deutsch');
    assert.match(body.messages[0].content, pattern);
    assert.match(body.messages[0].content, /citation keys/);
    assert.equal(body.messages[1].content, prompt);
  }
  assert.throws(() => requestBody('writing-model', prompt, undefined, 'translate'));
});

test('image generation uses image-capable endpoints and rejects remote or non-raster output', () => {
  const input = { prompt: 'A lake', model: 'image-model', size: '1024x1024' };
  assert.throws(() => imageRequest('foundry-local', input));
  assert.throws(() => imageRequest('foundry-cloud', { ...input, size: '512x512' }));
  assert.equal(imageRequest('foundry-cloud', input).output_format, 'png');
  assert.equal(imageRequest('local-image', input).response_format, 'b64_json');
  assert.equal(imageRequest('stable-diffusion', input).override_settings.sd_model_checkpoint, input.model);
  assert.throws(() => imageData({ data: [{ url: 'https://other.example/image.png' }] }));
  assert.throws(() => imageData({ data: [{ b64_json: btoa('<svg xmlns="https://example.test"/>') }] }));
});

test('bridge requires the configured origin and endpoint and forwards auth only to Foundry Cloud', async t => {
  const key = randomUUID();
  const seen = [];
  const server = createBridge({
    origins: [pages], upstreams: { 'foundry-cloud': cloud, 'foundry-local': local },
    fetchUpstream: async (target, options) => {
      seen.push({ target, authCorrect: options.headers['api-key'] === key, authPresent: 'api-key' in options.headers });
      return Response.json(target.endsWith('/models')
        ? { data: [{ id: 'yerel-model' }] }
        : { choices: [{ message: { content: 'Yanıt' }, finish_reason: 'length' }] });
    },
  });

  test('bridge sends Stable Diffusion and a dedicated cloud image resource only their expected image payloads', async t => {
    const stable = 'http://127.0.0.1:7860/sdapi/v1';
    const cloudImage = 'https://image-resource.openai.azure.com/openai/v1';
    const image = btoa('\x89PNG\r\n\x1a\n'.padEnd(24, '\0'));
    const sent = [];
    const server = createBridge({
      origins: [pages], upstreams: { 'foundry-cloud': cloud, 'stable-diffusion': stable }, cloudImageUrl: cloudImage,
      fetchUpstream: async (target, options) => {
        sent.push({ target, body: JSON.parse(options.body), authenticated: Boolean(options.headers['api-key']) });
        return Response.json(target.endsWith('/txt2img') ? { images: [image] } : { data: [{ b64_json: image }] });
      },
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise(resolve => server.close(resolve)));
    const base = `http://127.0.0.1:${server.address().port}`;
    const send = (provider, target, key) => fetch(`${base}/${provider}/images/generations`, {
      method: 'POST',
      headers: {
        Origin: pages, 'X-Dizgi-Bridge': '1', 'X-Dizgi-Target': target, 'Content-Type': 'application/json',
        ...(key ? { 'api-key': key } : {}),
      },
      body: JSON.stringify({ model: 'image-test', prompt: 'A lake', size: '1024x1024', save_images: true }),
    });
    const localResult = await send('stable-diffusion', stable, randomUUID());
    assert.equal(localResult.status, 200);
    assert.equal((await localResult.json()).data[0].b64_json, image);
    assert.equal(sent[0].target, `${stable}/txt2img`);
    assert.equal(sent[0].body.save_images, false);
    assert.equal(sent[0].authenticated, false);
    assert.equal((await send('foundry-cloud', cloud, randomUUID())).status, 400);
    assert.equal((await send('foundry-cloud', cloudImage, randomUUID())).status, 200);
    assert.equal(sent[1].target, 'https://image-resource.openai.azure.com/openai/deployments/image-test/images/generations?api-version=2025-04-01-preview');
    assert.equal(sent[1].body.output_format, 'png');
    assert.equal(sent[1].authenticated, true);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const route = `${base}/foundry-cloud/chat/completions`;
  const preflight = await fetch(route, {
    method: 'OPTIONS',
    headers: {
      Origin: pages, 'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'api-key,content-type,x-dizgi-bridge,x-dizgi-target',
      'Access-Control-Request-Private-Network': 'true',
    },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), pages);
  assert.equal(preflight.headers.get('access-control-allow-private-network'), 'true');
  const headers = { Origin: pages, 'X-Dizgi-Bridge': '1', 'X-Dizgi-Target': cloud, 'api-key': key, 'Content-Type': 'application/json' };
  const body = JSON.stringify(requestBody('model', 'Soru'));
  assert.equal((await fetch(route, { method: 'POST', headers: { ...headers, Origin: 'https://other.example' }, body })).status, 403);
  assert.equal((await fetch(route, { method: 'POST', headers: { ...headers, 'X-Dizgi-Target': `${cloud}/extra` }, body })).status, 400);
  assert.equal(seen.length, 0);
  const result = await fetch(route, { method: 'POST', headers, body });
  assert.equal(result.status, 200);
  assert.deepEqual((await result.json()).choices[0], { message: { content: 'Yanıt' }, finish_reason: 'length' });
  assert.equal(result.headers.get('cache-control'), 'no-store');
  const models = await fetch(`${base}/foundry-local/models`, { headers: { ...headers, 'X-Dizgi-Target': local } });
  assert.equal((await models.json()).data[0].id, 'yerel-model');
  assert.deepEqual(seen, [
    { target: `${cloud}/chat/completions`, authCorrect: true, authPresent: true },
    { target: `${local}/models`, authCorrect: false, authPresent: false },
  ]);
});
