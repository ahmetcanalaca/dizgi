import assert from 'node:assert/strict';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { servePreview } from '../tools/preview.mjs';

const desktop = process.env.DIZGI_WEBVIEW2_CDP;
const live = Boolean(process.env.DIZGI_QWEN_LIVE);
const { server, url } = desktop ? {} : await servePreview();
let browser;
try {
  const executablePath = process.env.DIZGI_BROWSER || (process.platform === 'win32'
    ? join(process.env['ProgramFiles(x86)'], 'Microsoft', 'Edge', 'Application', 'msedge.exe')
    : undefined);
  browser = desktop ? await chromium.connectOverCDP(desktop) : await chromium.launch({ executablePath });
  const context = desktop ? browser.contexts()[0] : await browser.newContext();
  const page = desktop ? context.pages()[0] : await context.newPage();
  page.setDefaultTimeout(15000);
  const requested = [];
  context.on('request', request => requested.push(request.url()));
  if (!live) {
    await context.route('**/ai/qwen-worker.js', route => route.fulfill({
      contentType: 'text/javascript',
      body: `self.onmessage = ({ data }) => {
        if (data.type === 'load') {
          postMessage({type:'progress',percentage:20});
          setTimeout(() => postMessage({type:'ready'}), 1200);
        } else if (data.type === 'generate') {
          const valid = data.messages.length === 2 && data.messages[1].content.startsWith('What is the capital of France?');
          postMessage(valid ? {type:'reply',text:'Paris'} : {type:'error',code:'generate'});
        }
      };`,
    }));
  }
  await page.goto(desktop ? 'https://dizgi.example/index.html' : url);
  await page.waitForFunction(() => !document.querySelector('#new-project').disabled);
  if (await page.locator('#project-home').isHidden()) await page.locator('#projects-home').click();
  await page.locator('#project-list .project-card-title').first().click();
  await page.locator('#open-ai').click();
  await page.locator('#provider').selectOption('browser-ai');
  assert.ok(await page.locator('#endpoint-field').isHidden());
  assert.ok(await page.locator('#key-field').isHidden());
  assert.ok(await page.locator('#send-ai').isDisabled());
  assert.ok(requested.every(address => !address.includes('/ai/qwen-worker.js') && !address.includes('huggingface.co')));
  const stored = () => page.evaluate(async () => ({
    dbs: (await indexedDB.databases()).map(db => db.name).sort(),
    caches: (await caches.keys()).sort(),
    local: Object.entries(localStorage),
    session: Object.entries(sessionStorage),
  }));
  const before = await stored();
  if (!live) {
    await page.locator('#load-browser-model').click();
    await page.getByRole('button', { name: 'Durdur', exact: true }).click();
    await page.getByText('Qwen durduruldu ve bellekten kaldırıldı.').waitFor();
    assert.ok(await page.locator('#send-ai').isDisabled());
  }
  await page.locator('#load-browser-model').click();
  await page.waitForFunction(() => ['ok', 'error'].includes(document.querySelector('#ai-status').dataset.state), undefined, { timeout: live ? 250000 : 10000 });
  assert.equal(await page.locator('#ai-status').textContent(), 'Qwen hazır.');
  const priorRequests = requested.length;
  await page.locator('#prompt').fill('What is the capital of France? Reply with only the city name.');
  await page.locator('#send-ai').click();
  await page.waitForFunction(() => ['ok', 'error'].includes(document.querySelector('#ai-status').dataset.state), undefined, { timeout: live ? 130000 : 10000 });
  assert.equal(await page.locator('#ai-status').textContent(), 'Yanıt hazır.');
  assert.match(await page.locator('#reply').textContent(), /Paris/i);
  assert.deepEqual(requested.slice(priorRequests), [], 'Inference must not issue network requests');
  await page.locator('#unload-browser-model').click();
  assert.ok(await page.locator('#send-ai').isDisabled());
  assert.match(await page.locator('#reply').textContent(), /Paris/i);
  await page.locator('#clear-browser-model').click();
  assert.equal(await page.locator('#prompt').inputValue(), '');
  assert.equal(await page.locator('#reply').textContent(), '');
  assert.deepEqual(await stored(), before);
  await page.reload();
  await page.locator('#open-ai').click();
  await page.locator('#provider').selectOption('browser-ai');
  assert.ok(await page.locator('#send-ai').isDisabled());
  console.log(live ? 'Official Qwen model ran locally; no inference requests or persisted state.' : 'Opt-in, model stop, unload, clear and reload workflows passed.');
} finally {
  await browser?.close();
  if (server) await new Promise(resolve => server.close(resolve));
}
