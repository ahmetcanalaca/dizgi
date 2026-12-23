import assert from 'node:assert/strict';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { servePreview } from '../tools/preview.mjs';

const desktop = process.env.DIZGI_WEBVIEW2_CDP;
const live = Boolean(process.env.DIZGI_QWEN_LIVE);
const { server, url } = desktop ? {} : await servePreview();
const fixture = String.raw`\documentclass{article}
\begin{document}
\section{Deney}\label{sec:deney}
Merhaba dünya.
Kediler süt içer.
Bu çalışmada iki farklı yöntemin doğruluğunu karşılaştırdık.
$x^2=4$ \cite{ornek}
% Aynen kalsın.
\end{document}`;
const request = "main.tex'teki Türkçe yazıların hepsini İngilizce yap";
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
  const problems = [];
  context.on('request', call => requested.push(call.url()));
  page.on('pageerror', error => problems.push(error.message));
  if (!desktop) {
    await context.route('**/deployment.json', route => route.fulfill({
      json: { version: 1, deployments: [{ id: 'tab-only-fixture', loopback: true, path: '/dizgi/', storage: 'none' }] },
    }));
  }
  if (!live) {
    await context.route('**/ai/qwen-worker.js', route => route.fulfill({
      contentType: 'text/javascript',
      body: `self.onmessage = ({ data }) => {
        if (data.type === 'load') {
          if (data.model === 'qwen2.5-0.5b') return postMessage({type:'progress',percentage:20});
          if (data.model !== 'qwen3.5-2b') return postMessage({type:'error',code:'load'});
          setTimeout(() => postMessage({type:'ready'}), 1200);
        } else if (data.type === 'generate') {
          const [system, user] = data.messages;
          if (data.task === 'translate-file' && system?.content === 'Translate the Turkish text to English. Output the English translation only.') {
            if (user?.content === 'Eksik yanıt.') return postMessage({type:'error',code:'incomplete'});
            const translated = new Map([
              ['Deney', 'Experiment'], ['Merhaba dünya.', 'Hello world.'], ['Kediler süt içer.', 'Cats drink milk.'],
              ['Bu çalışmada iki farklı yöntemin doğruluğunu karşılaştırdık.', 'In this study, we compared the accuracy of two different methods.'],
              ['Döngü denemesi.', 'Bir LaTeX kod bloğu kullanın. Bir LaTeX kod bloğu kullanın. Bir LaTeX kod bloğu kullanın.'],
            ]).get(user?.content);
            setTimeout(() => postMessage(translated ? {type:'reply',text:translated} : {type:'error',code:'generate'}), 420);
          } else {
            const valid = data.task === 'chat' && data.messages.length === 2 && user?.content === 'What is the capital of France? Reply with only the city name.';
            postMessage(valid ? {type:'reply',text:'Paris'} : {type:'error',code:'generate'});
          }
        }
      };`,
    }));
  }
  await page.goto(desktop ? 'https://dizgi.example/index.html' : url);
  await page.waitForFunction(() => !document.querySelector('#new-project').disabled);
  if (await page.locator('#project-home').isHidden()) await page.locator('#projects-home').click();
  await page.locator('#project-list .project-card-title').first().click();
  const editor = page.getByRole('textbox', { name: 'LaTeX kaynak kodu' });
  const editorText = async () => (await page.locator('.cm-line').allTextContents()).join('\n');
  const replace = async text => {
    await editor.press('Control+a');
    await page.keyboard.insertText(text);
  };
  const status = page.locator('#ai-status');
  const preview = page.locator('#reply');
  const apply = page.locator('#apply-ai');
  const send = page.locator('#send-ai');
  const file = name => page.locator('#file-tree').getByRole('button', { name, exact: true });
  const open = page.locator('#open-ai');
  const checkpoint = page.locator('#qwen-model');
  const load = page.locator('#load-browser-model');
  const notes = 'ceviri-notu.tex';
  await page.locator('#new-file').click();
  await page.locator('#name-input').fill(notes);
  await page.locator('#name-submit').click();
  await replace('Not dosyası.');
  await file('main.tex').click();
  await replace(fixture);
  await file(notes).click();

  await open.press('Enter');
  assert.ok(await page.locator('#ai-task').evaluate(element => document.activeElement === element));
  await page.locator('#provider').selectOption('browser-ai');
  assert.ok(await page.locator('#endpoint-field').isHidden());
  assert.ok(await page.locator('#key-field').isHidden());
  assert.ok(await page.locator('#send-ai').isDisabled());
  assert.equal(await checkpoint.inputValue(), 'qwen3.5-2b');
  assert.match(await checkpoint.locator('option:checked').textContent(), /1,28 GB/);
  await page.locator('#language').click();
  assert.match(await checkpoint.locator('option:checked').textContent(), /1\.28 GB/);
  await page.locator('#language').click();
  assert.ok(requested.every(address => !address.includes('/ai/qwen-worker.js') && !address.includes('huggingface.co')));
  const stored = () => page.evaluate(async () => ({
    dbs: (await indexedDB.databases()).map(db => db.name).sort(),
    caches: (await caches.keys()).sort(),
    files: await Array.fromAsync((await navigator.storage.getDirectory()).keys()),
    local: Object.entries(localStorage),
    session: Object.entries(sessionStorage),
  }));
  const before = desktop ? undefined : await stored();
  if (!desktop) assert.deepEqual(before, { dbs: [], caches: [], files: [], local: [], session: [] });
  if (!live) {
    await checkpoint.selectOption('qwen2.5-0.5b');
    assert.match(await checkpoint.locator('option:checked').textContent(), /430 MB/);
    assert.ok(requested.every(address => !address.includes('/ai/qwen-worker.js')));
    await load.click();
    await page.getByText('Qwen indiriliyor · %20', { exact: true }).waitFor();
    assert.ok(await checkpoint.isDisabled());
    await page.getByRole('button', { name: 'Durdur', exact: true }).click();
    await page.getByText('Qwen durduruldu ve bellekten kaldırıldı.').waitFor();
    assert.ok(await send.isDisabled());
    assert.ok(await checkpoint.isEnabled());
    await checkpoint.selectOption('qwen3.5-2b');
  }
  const loadStart = Date.now();
  await load.click();
  await page.waitForFunction(() => ['ok', 'error'].includes(document.querySelector('#ai-status').dataset.state), undefined, { timeout: live ? 610000 : 10000 });
  assert.equal(await page.locator('#ai-status').textContent(), 'Qwen hazır.');
  assert.ok(await checkpoint.isDisabled(), 'Unload the current model before choosing another');
  if (live) {
    console.log(`Qwen3.5 2B downloaded and loaded in ${(Date.now() - loadStart) / 1000}s.`);
    assert.ok(requested.some(address => address.startsWith('https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/resolve/') && address.endsWith('/Qwen3.5-2B-Q4_K_M.gguf')));
    assert.ok(requested.every(address => !address.includes('jsdelivr.net') && !address.includes('Qwen2.5-0.5B')));
  }
  const priorRequests = requested.length;
  const finished = () => page.waitForFunction(() => ['ok', 'error'].includes(document.querySelector('#ai-status').dataset.state), undefined, { timeout: live ? 600000 : 10000 });
  if (live) {
    await page.locator('#prompt').fill('1,'.repeat(2400));
    await send.click();
    await finished();
    assert.match(await status.textContent(), /metin fazla uzun/);
    assert.ok(await send.isEnabled(), 'An oversized prompt must not force a model download');
    await page.locator('#prompt').fill('LaTeX ile bir başlığı kalın yazmak için hangi komutu kullanırım? Yalnızca tek bir örnek ver.');
    await send.click();
    await finished();
    assert.match(await preview.textContent(), /\\textbf\{[^}]+\}/);
    assert.doesNotMatch(await preview.textContent(), /<\/?think>/);
  }
  await page.locator('#prompt').fill('What is the capital of France? Reply with only the city name.');
  await send.click();
  await finished();
  assert.equal(await status.textContent(), 'Yanıt hazır.');
  assert.match(await preview.textContent(), /Paris/i);

  await page.locator('#prompt').fill(request);
  await send.click();
  assert.equal(await page.locator('#ai-task').inputValue(), 'translate-file');
  assert.equal(await page.locator('#source-file').inputValue(), 'main.tex', 'Use the named file, not the active notes file');
  assert.equal(await page.locator('#source-language').inputValue(), 'Turkish');
  assert.equal(await page.locator('#target-language').inputValue(), 'English');
  assert.match(await page.locator('#source-description').textContent(), /main\.tex · satır 1–9/);
  assert.equal(await editorText(), 'Not dosyası.');
  assert.ok(await preview.isHidden(), 'Chat reroutes to confirmation, not directly to inference');
  assert.ok(await page.locator('#include-source').isHidden(), 'Local inference needs no external source consent');
  const translationStart = Date.now();
  await send.click();
  await page.locator('#ai-status[data-state="busy"]').waitFor();
  await page.locator('#mobile-pdf').click();
  assert.ok(await page.locator('#pdf-pane').isVisible());
  await page.locator('#mobile-ai').click();
  await file('main.tex').click();
  assert.equal(await editorText(), fixture, 'Tree stays interactive without modifying main.tex during inference');
  await file(notes).click();
  await editor.press('End');
  await page.keyboard.insertText(' Ek düzenleme.');
  await finished();
  assert.equal(await status.getAttribute('data-state'), 'ok', await status.textContent());
  const translated = await preview.textContent();
  if (live) console.log(`Four Turkish prose sections in ${(Date.now() - translationStart) / 1000}s:\n${translated}`);
  const lines = translated.split('\n');
  assert.equal(lines[2], String.raw`\section{Experiment}\label{sec:deney}`);
  assert.match(lines[3], /^Hello,? world[.!]$/i);
  assert.match(lines[4], /^(?:The )?cats drink milk\.$/i);
  assert.match(lines[5], /\baccuracy\b/i);
  assert.match(lines[5], /\btwo (?:different )?methods\b/i);
  assert.match(lines[5], /\bcompared\b/i);
  assert.equal(translated, fixture.replace('Deney', 'Experiment').replace('Merhaba dünya.', lines[3])
    .replace('Kediler süt içer.', lines[4]).replace('Bu çalışmada iki farklı yöntemin doğruluğunu karşılaştırdık.', lines[5]));
  assert.equal(await editorText(), 'Not dosyası. Ek düzenleme.');
  assert.ok(await editor.isVisible());
  assert.deepEqual(requested.slice(priorRequests), [], 'Inference must not issue network requests');
  if (live) {
    await page.locator('#unload-browser-model').click();
    assert.ok(await send.isDisabled());
    assert.equal(await preview.textContent(), translated);
  }
  await apply.click();
  assert.equal(await page.locator('#current-name').textContent(), 'main.tex');
  assert.equal(await editorText(), translated);
  if (live) {
    // BusyTeX may cache its own compiler assets; measure AI storage before compiling.
    if (!desktop) assert.deepEqual(await stored(), before);
    await editor.press('Control+Enter');
    await page.locator('#compile-status[data-state="ok"]').waitFor({ timeout: 125000 });
    await page.locator('#mobile-pdf').click();
    await page.locator('#pdf-pages canvas').first().waitFor();
    await page.locator('#mobile-ai').click();
  }
  await editor.press('Control+z');
  assert.equal(await editorText(), fixture);

  if (!live) {
    await send.click();
    await page.locator('#ai-status[data-state="busy"]').waitFor();
    await editor.press('Control+End');
    await page.keyboard.insertText('\n% Eşzamanlı düzenleme.');
    await finished();
    assert.match(await status.textContent(), /Kaynak dosya değişti/);
    assert.ok(await apply.isDisabled());
    assert.equal(await editorText(), `${fixture}\n% Eşzamanlı düzenleme.`);

    const invalid = fixture.replace('Kediler süt içer.', 'Döngü denemesi.');
    await replace(invalid);
    await send.click();
    await finished();
    assert.match(await status.textContent(), /geçersiz veya tekrarlı/);
    assert.ok(await apply.isHidden(), 'A repeated prose-only reply cannot replace the file');
    assert.equal(await editorText(), invalid);
    await replace(fixture.replace('Deney', 'Eksik yanıt.'));
    await send.click();
    await finished();
    assert.match(await status.textContent(), /yanıtı tamamlamadı/);
    assert.ok(await apply.isHidden() && await send.isEnabled(), 'Do not apply a partial response or unload the model');
    assert.deepEqual(requested.slice(priorRequests), [], 'Mock inference must not issue network requests');
    await page.locator('#unload-browser-model').click();
    assert.ok(await send.isDisabled());
  }
  assert.ok(await checkpoint.isEnabled());
  await page.locator('#clear-browser-model').click();
  assert.equal(await page.locator('#prompt').inputValue(), '');
  assert.equal(await preview.textContent(), '');
  if (!desktop && !live) assert.deepEqual(await stored(), before);
  await page.locator('#close-ai').press('Escape');
  assert.ok(await page.locator('#ai-panel').isHidden());
  assert.ok(await open.evaluate(element => document.activeElement === element));
  await page.reload();
  if (!desktop) {
    await page.locator('#project-home').waitFor();
    await page.locator('#project-list .project-card-title').first().click();
    assert.doesNotMatch(await editorText(), /sec:deney/);
  }
  await open.click();
  await page.locator('#provider').selectOption('browser-ai');
  assert.ok(await send.isDisabled());
  assert.deepEqual(problems, []);
  console.log(live ? 'Qwen3.5 2B: local chat, Turkish translation, tab-memory operation, LaTeX compilation and undo passed.' :
    'Mocked Qwen: model choice, cancellation, named-file translation and invalid result protection passed.');
} finally {
  await browser?.close();
  if (server) await new Promise(resolve => server.close(resolve));
}
