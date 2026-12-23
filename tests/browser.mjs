import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { zipSync } from 'fflate';
import { chromium } from 'playwright-core';
import { createBridge } from '../tools/bridge.mjs';
import { servePreview } from '../tools/preview.mjs';

const desktop = process.env.DIZGI_WEBVIEW2_CDP;
const liveFoundry = process.env.DIZGI_FOUNDRY_LOCAL;
const liveModel = process.env.DIZGI_FOUNDRY_MODEL;
const { server, url } = desktop ? {} : await servePreview();
let browser;
let bridge;
try {
  const executablePath = process.env.DIZGI_BROWSER || (process.platform === 'win32'
    ? join(process.env['ProgramFiles(x86)'], 'Microsoft', 'Edge', 'Application', 'msedge.exe')
    : undefined);
  browser = desktop ? await chromium.connectOverCDP(desktop) : await chromium.launch({ executablePath });
  const context = desktop ? browser.contexts()[0] : await browser.newContext({ viewport: { width: 1360, height: 860 }, deviceScaleFactor: 1.5 });
  const page = desktop ? context.pages()[0] : await context.newPage();
  page.setDefaultTimeout(18000);
  const problems = [];
  const requests = [];
  const cspFailures = [];
  page.on('pageerror', error => problems.push(error.stack ?? error.message));
  page.on('request', request => requests.push(request.url()));
  page.on('console', message => {
    if (message.type() === 'error' && message.text().includes('Content Security Policy')) cspFailures.push(message.text());
  });
  await page.goto(desktop ? 'https://dizgi.example/index.html' : url);
  const origin = new URL(page.url()).origin;
  assert.equal(await page.title(), 'Dizgi — LaTeX çalışma alanı');
  await page.waitForFunction(() => !document.querySelector('#new-project').disabled);
  if (await page.locator('#project-home').isHidden()) await page.locator('#projects-home').click();
  await page.getByRole('heading', { name: 'Projelerim' }).waitFor();
  await page.locator('#project-list .project-card-title').first().click();

  if (await page.locator('html').getAttribute('data-theme') === 'dark') {
    await page.getByRole('button', { name: 'Beyaz temaya geç' }).click();
  }
  await page.getByRole('button', { name: 'Siyah temaya geç' }).click();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  await page.reload();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  const contrast = () => page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    const rgb = name => {
      const hex = style.getPropertyValue(name).trim().slice(1);
      return (hex.length === 3 ? [...hex].map(digit => digit + digit) : hex.match(/.{2}/g)).map(value => parseInt(value, 16) / 255);
    };
    const lightness = value => value.reduce((sum, channel, index) => sum + [0.2126, 0.7152, 0.0722][index] *
      (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4), 0);
    const contrastOf = (first, second) => {
      const sorted = [lightness(rgb(first)), lightness(rgb(second))].sort((a, b) => b - a);
      return (sorted[0] + 0.05) / (sorted[1] + 0.05);
    };
    return Math.min(contrastOf('--ink', '--surface'), contrastOf('--muted', '--surface'), contrastOf('--muted', '--background'));
  });
  assert.ok(await contrast() >= 4.5);
  const status = page.locator('#compile-status');
  const compile = page.locator('#compile');
  const paper = page.locator('#paper-area');
  const count = page.locator('#page-count');
  const canvas = page.locator('#pdf-pages [data-page="1"] canvas');
  await compile.click();
  await page.waitForFunction(() => /^(ok|error)$/.test(document.querySelector('#compile-status').dataset.state), undefined, { timeout: 125000 });
  assert.equal(await status.textContent(), 'PDF hazır', (await page.locator('#log').textContent()).slice(-1800));
  await canvas.waitFor();
  assert.equal(await count.textContent(), '1 / 1');
  const lineOffset = await page.evaluate(() => {
    const firstLine = document.querySelector('.cm-line');
    const firstNumber = [...document.querySelectorAll('.cm-lineNumbers .cm-gutterElement')].find(el => el.textContent === '1');
    return Math.abs(firstLine.getBoundingClientRect().top - firstNumber.getBoundingClientRect().top);
  });
  assert.ok(lineOffset < 2, `The first source line and its number must align: ${lineOffset}px`);
  assert.ok(await canvas.evaluate(element => {
    const data = element.getContext('2d').getImageData(0, 0, element.width, element.height).data;
    return data.some((value, index) => index % 4 === 0 && value < 60 && data[index + 3] === 255);
  }), 'PDF canvas must contain rendered ink');
  assert.ok(await canvas.evaluate(element => {
    const bounds = element.getBoundingClientRect();
    const area = element.closest('#paper-area').getBoundingClientRect();
    return bounds.bottom <= area.bottom + 1 && element.width >= bounds.width * Math.min(devicePixelRatio, 2) - 1;
  }), 'The full PDF page must fit the viewport with a high-DPI canvas');
  assert.ok(requests.every(address => address.startsWith(`${origin}/`) || address.startsWith('blob:')), 'TeX and PDF assets must be same-origin');
  const download = page.getByRole('button', { name: 'PDF indir' });
  const [pdf] = await Promise.all([page.waitForEvent('download'), download.click()]);
  assert.equal(pdf.suggestedFilename(), 'main.pdf');
  assert.equal((await readFile(await pdf.path())).subarray(0, 5).toString(), '%PDF-');
  if (process.env.DIZGI_CAPTURE && !desktop) {
    await mkdir('test-results', { recursive: true });
    await page.screenshot({ path: join('test-results', 'dark.png') });
    await page.getByRole('button', { name: 'Beyaz temaya geç' }).click();
    assert.ok(await contrast() >= 4.5);
    await page.screenshot({ path: join('test-results', 'light.png') });
    await page.setViewportSize({ width: 390, height: 840 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await page.setViewportSize({ width: 1360, height: 860 });
  }

  const editor = page.getByRole('textbox', { name: 'LaTeX kaynak kodu' });
  const replace = async text => {
    await editor.focus();
    await editor.press('Control+a');
    await page.keyboard.insertText(text);
  };
  const example = String.raw`\documentclass[11pt,a4paper]{article}
\usepackage[utf8]{inputenc}
\usepackage[T1]{fontenc}
\usepackage[english]{babel}
\usepackage{geometry}
\usepackage{hyperref}
\usepackage[dvipsnames]{xcolor}
\usepackage{titlesec}
\usepackage{enumitem}
\usepackage{fancyhdr,longtable,tabularx,microtype,setspace}
\usepackage[most]{tcolorbox}
\usepackage{booktabs}
\usepackage{mathtools,siunitx,multirow,makecell}
\usepackage{pgfplots}
\pgfplotsset{compat=1.18}
\DeclarePairedDelimiter{\abs}{\lvert}{\rvert}
\titleformat{\section}{\normalfont\bfseries\color{RoyalBlue}}{\thesection}{1em}{}
\begin{document}
\section{Offline packages}
\textbf{Bold text}, \textit{italic text}, and accented letters: Çalışma.
\begin{tcolorbox}[enhanced,breakable,title=Package dependencies,colframe=RoyalBlue]
The box contains \qty{2}{\metre} and $\abs{-2}$.
\end{tcolorbox}
\begin{tcblisting}{listing only}
Example code in a box.
\end{tcblisting}
\begin{itemize}[nosep]\item First \item Second\end{itemize}
\begin{tabular}{lc}\toprule \makecell{Item\\name} & Value \\\midrule \multirow{2}{*}{One} & Two \\ & Three \\\bottomrule\end{tabular}

\begin{tikzpicture}
\begin{axis}[width=6cm,height=4cm]
\addplot coordinates {(0,0) (1,1)};
\end{axis}
\end{tikzpicture}
${String.raw`\par This longer document uses multiple packages and the original T1 Computer Modern fonts.`.repeat(65)}
\end{document}`;
  await replace(example);
  await compile.click();
  await page.waitForFunction(() => /^(ok|error)$/.test(document.querySelector('#compile-status').dataset.state), undefined, { timeout: 125000 });
  assert.equal(await status.textContent(), 'PDF hazır', (await page.locator('#log').textContent()).slice(-4000));
  const packageLog = await page.locator('#log').textContent();
  for (const packageName of ['xcolor', 'titlesec', 'tcolorbox', 'environ', 'trimspaces', 'pdfcol', 'tikzfill', 'listings', 'siunitx', 'mathtools', 'pgfplots']) {
    assert.ok(packageLog.includes(`${packageName}.sty`) || packageLog.includes(`${packageName}.image.sty`), `${packageName} must load from the offline catalog`);
  }
  assert.match(packageLog, /cm-super.*\.pfb/);

  await replace(String.raw`\documentclass{article}\usepackage{dizgilocaltest}\begin{document}\dizgiLocalProof\end{document}`);
  await compile.click();
  await page.locator('#compile-status[data-state="error"]').waitFor();
  assert.equal(await status.textContent(), 'Eksik paket: dizgilocaltest.sty');
  assert.match(await page.locator('#diagnostic-title').textContent(), /dizgilocaltest\.sty/);
  const packageBytes = zipSync({
    'tex/latex/dizgilocaltest/dizgilocaltest.sty': new TextEncoder().encode(String.raw`\ProvidesPackage{dizgilocaltest}
\newcommand{\dizgiLocalProof}{Local package installed.}`),
  });
  await page.locator('#package-zip').setInputFiles({ name: 'test-package.tds.zip', mimeType: 'application/zip', buffer: Buffer.from(packageBytes) });
  await page.locator('#file-tree').getByRole('button', { name: 'dizgilocaltest.sty', exact: true }).waitFor();
  await compile.click();
  await page.locator('#compile-status[data-state="ok"]').waitFor();

  await replace(String.raw`\documentclass{article}\begin{document}\NonexistentDizgiCommand\end{document}`);
  await compile.click();
  await page.locator('#compile-status[data-state="error"]').waitFor();
  assert.match(await page.locator('#log').textContent(), /Undefined control sequence/);
  assert.match(await page.locator('#preview-label').textContent(), /Önceki çıktı/);
  assert.ok(await download.isEnabled(), 'Previous PDF remains downloadable');

  await replace(String.raw`\documentclass{article}\begin{document}First page\newpage Second page\end{document}`);
  await editor.press('Control+Enter');
  await page.locator('#compile-status[data-state="ok"]').waitFor();
  await canvas.waitFor();
  assert.equal(await page.locator('.pdf-sheet').count(), 2);
  await paper.hover();
  await page.mouse.wheel(0, 1300);
  await page.waitForFunction(() => document.querySelector('#page-count').value === '2 / 2');
  await page.locator('#pdf-pages [data-page="2"] canvas').waitFor();
  await page.mouse.wheel(0, -1300);
  await page.waitForFunction(() => document.querySelector('#page-count').value === '1 / 2');
  const initialScale = await page.locator('#pdf-scale').textContent();
  const editorSize = await editor.evaluate(element => ({ font: getComputedStyle(element).fontSize, width: innerWidth, ratio: devicePixelRatio }));
  await page.keyboard.down('Control');
  try { await page.mouse.wheel(0, -130); } finally { await page.keyboard.up('Control'); }
  await page.waitForFunction(initial => parseFloat(document.querySelector('#pdf-scale').value) > parseFloat(initial), initialScale);
  assert.deepEqual(await editor.evaluate(element => ({ font: getComputedStyle(element).fontSize, width: innerWidth, ratio: devicePixelRatio })), editorSize);
  assert.match(await page.locator('#pdf-pages [data-page="1"]').getAttribute('aria-label'), /PDF 1 \/ 2/);
  if (process.env.DIZGI_CHECK_LONG_PDF) {
    await replace(String.raw`\documentclass{article}\begin{document}` +
      Array.from({ length: 16 }, (_, index) => `Page ${index + 1}`).join(String.raw`\newpage `) + String.raw`\end{document}`);
    await compile.click();
    await page.locator('#compile-status[data-state="ok"]').waitFor({ timeout: 125000 });
    await page.locator('#pdf-pages [data-page="16"]').waitFor();
    await paper.evaluate(area => { area.scrollTop = area.scrollHeight; });
    await page.locator('#pdf-pages [data-page="16"] canvas').waitFor();
    assert.equal(await count.textContent(), '16 / 16');
    assert.ok(await page.locator('#pdf-pages canvas').count() <= 5, 'Only nearby pages should use canvas memory');
  }
  assert.match(await page.locator('#compile-status').textContent(), /PDF hazır/);
  const currentSource = await editor.textContent();
  await page.getByRole('button', { name: 'Switch to English' }).click();
  assert.equal(await page.title(), 'Dizgi — LaTeX workspace');
  assert.equal(await page.getByRole('textbox', { name: 'LaTeX source code' }).textContent(), currentSource);
  assert.equal(await page.getByRole('link', { name: 'Help and source' }).getAttribute('href'), './GUIDE.html');
  await page.reload();
  assert.equal(await page.locator('html').getAttribute('lang'), 'en');
  assert.equal(await page.getByRole('textbox', { name: 'LaTeX source code' }).textContent(), currentSource);
  await page.getByRole('button', { name: 'Türkçeye geç' }).click();

  {
    const cloud = 'https://dizgi-sample.services.ai.azure.com/openai/v1';
    const key = randomUUID();
    let cloudChecked = false;
    await page.route(`${cloud}/chat/completions`, async route => {
      const request = route.request();
      const headers = {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'POST',
        'Access-Control-Allow-Headers': 'api-key, content-type',
      };
      if (request.method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers });
        return;
      }
      const body = request.postDataJSON();
      cloudChecked = (await request.headerValue('api-key')) === key &&
        body.model === 'deployment-name' && body.messages[1].content === 'Kısa bir LaTeX başlığı yaz.';
      await route.fulfill({
        headers,
        json: { choices: [{ message: { content: '```latex\n\\section{Taslak}\n```' } }] },
      });
    });
    const keyInput = page.getByLabel('API anahtarı');
    const provider = page.getByLabel('Sağlayıcı', { exact: true });
    await page.getByRole('button', { name: 'AI asistanı' }).click();
    await provider.selectOption('foundry-cloud');
    await page.getByLabel('API adresi').fill(cloud);
    await keyInput.fill(key);
    await page.getByLabel('Model / dağıtım adı').fill('deployment-name');
    await page.getByLabel('Ne yapmak istiyorsunuz?').fill('Kısa bir LaTeX başlığı yaz.');
    await page.getByRole('button', { name: 'Gönder', exact: true }).click();
    await page.locator('#ai-status[data-state="ok"]').waitFor();
    assert.ok(cloudChecked, 'Cloud call must use the right API key header and omit source by default');
    assert.ok(await page.evaluate(candidate => {
      for (const storage of [localStorage, sessionStorage]) {
        for (let i = 0; i < storage.length; i++) if (storage.getItem(storage.key(i)).includes(candidate)) return false;
      }
      return true;
    }, key), 'Cloud key must not use persistent or session storage APIs');
    await page.getByRole('button', { name: 'İmleç konumuna ekle' }).click();
    assert.match(await editor.textContent(), /\\section\{Taslak\}/);
    await page.reload();
    await page.getByRole('button', { name: 'AI asistanı' }).click();
    await provider.selectOption('foundry-cloud');
    assert.equal(await keyInput.inputValue(), '');

    const local = 'http://127.0.0.1:11434/v1';
    const textCalls = [];
    let incomplete = false;
    await page.route(`${local}/**`, async route => {
      const request = route.request();
      const headers = {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'GET, POST',
        'Access-Control-Allow-Headers': 'content-type',
        'Access-Control-Allow-Private-Network': 'true',
      };
      if (request.method() === 'OPTIONS') await route.fulfill({ status: 204, headers });
      else if (request.url().endsWith('/models')) await route.fulfill({ headers, json: { data: [{ id: 'yerel-deneme' }] } });
      else {
        const messages = request.postDataJSON().messages;
        textCalls.push(messages);
        const translate = messages[0].content.startsWith("Translate the user's text into English.");
        await route.fulfill({
          headers,
          json: { choices: [{ message: { content: translate ? 'Hello world.' : 'Yerel AI yanıtı' }, finish_reason: incomplete ? 'length' : 'stop' }] },
        });
      }
    });
    await provider.selectOption('local-ai');
    await page.getByRole('button', { name: 'Modelleri listele' }).click();
    await page.locator('#ai-status[data-state="ok"]').waitFor();
    assert.equal(await page.getByLabel('Model / dağıtım adı').inputValue(), 'yerel-deneme');
    await page.getByLabel('Ne yapmak istiyorsunuz?').fill('Yerel model denemesi.');
    await page.getByRole('button', { name: 'Gönder', exact: true }).click();
    await page.locator('#ai-status[data-state="ok"]').waitFor();
    assert.equal(await page.locator('#reply').textContent(), 'Yerel AI yanıtı');
    const sourceBeforeInsert = await editor.textContent();
    await editor.press('Control+a');
    await page.locator('#apply-ai').click();
    assert.match(await page.locator('#ai-status').textContent(), /tüm LaTeX dosyasının yerini alamaz/);
    assert.equal(await editor.textContent(), sourceBeforeInsert);

    const task = page.getByLabel('İşlem');
    const sample = String.raw`\documentclass{article}
\begin{document}
Merhaba dünya.
\label{sec:giris}\(x^2=4\)
\end{document}`;
    await replace(sample);
    assert.ok(await page.locator('#ai-panel').isVisible());
    assert.ok(await page.locator('#file-tree').isVisible());
    const scope = page.locator('#source-scope');
    const consent = page.locator('#include-source');
    const send = page.locator('#send-ai');
    const priorCalls = textCalls.length;
    await scope.selectOption('lines');
    await page.locator('#source-first').fill('3');
    await page.locator('#source-last').fill('3');
    await send.click();
    assert.match(await page.locator('#ai-status').textContent(), /izin kutusunu/);
    assert.equal(textCalls.length, priorCalls);
    await consent.check();
    await send.click();
    await page.locator('#ai-status[data-state="ok"]').waitFor();
    assert.equal(textCalls.at(-1)[1].content, 'Yerel model denemesi.\n\nLaTeX kaynağı (main.tex:3–3):\nMerhaba dünya.');
    assert.ok(!(await consent.isChecked()), 'Consent is consumed by the request');
    await page.locator('#jump-result-source').click();
    assert.ok(await editor.evaluate(element => document.activeElement === element));
    await scope.selectOption('selection');
    assert.match(await page.locator('#source-description').textContent(), /main\.tex · satır 3/);
    await consent.check();
    await editor.press('ArrowRight');
    assert.ok(!(await consent.isChecked()), 'Changing the editor selection revokes consent');
    assert.ok(await page.locator('#include-source').isHidden());

    await page.locator('#translate-file').click();
    await page.locator('#target-language').fill('English');
    await send.click();
    assert.equal(textCalls.length, priorCalls + 1);
    assert.match(await page.locator('#ai-status').textContent(), /izin kutusunu/);
    await consent.check();
    incomplete = true;
    await send.click();
    await page.locator('#ai-status[data-state="error"]').waitFor();
    assert.ok(await page.locator('#apply-ai').isHidden(), 'A truncated provider reply is never applicable');
    incomplete = false;
    await consent.check();
    await send.click();
    await page.locator('#ai-status[data-state="ok"]').waitFor();
    assert.equal(textCalls.at(-1)[1].content, 'Merhaba dünya.', 'The provider gets only the confirmed prose, not protected LaTeX');
    assert.equal(await page.locator('#reply').textContent(), sample.replace('Merhaba dünya.', 'Hello world.'));
    assert.match(await editor.textContent(), /Merhaba dünya/);
    await page.locator('#apply-ai').click();
    const translatedLines = await page.locator('.cm-line').allTextContents();
    await editor.press('Control+Enter');
    await page.locator('#compile-status[data-state="ok"]').waitFor({ timeout: 125000 });
    assert.deepEqual(await page.locator('.cm-line').allTextContents(), translatedLines, 'The compile shortcut must not insert a blank line');
    await editor.press('Control+z');
    assert.equal((await page.locator('.cm-line').allTextContents()).join('\n'), sample);
    assert.ok(await page.locator('#ai-panel').isVisible(), 'The compile shortcut still works with the assistant open');

    for (const [mode, instruction] of [
      ['correct', /spelling, grammar/], ['paraphrase', /fresh wording/], ['translate', /"Deutsch"/],
    ]) {
      await task.selectOption(mode);
      if (mode === 'translate') await page.getByLabel('Hedef dil').fill('Deutsch');
      await page.getByLabel('İşlenecek metin').fill('İşlenecek metin.');
      await page.getByRole('button', { name: 'Gönder', exact: true }).click();
      await page.locator('#ai-status[data-state="ok"]').waitFor();
      assert.match(textCalls.at(-1)[0].content, instruction);
      assert.equal(textCalls.at(-1)[1].content, 'İşlenecek metin.');
    }

    const png = await page.evaluate(() => {
      const sample = document.createElement('canvas');
      sample.width = sample.height = 2;
      return sample.toDataURL('image/png').split(',')[1];
    });
    const imageCalls = [];
    for (const target of [
      'http://127.0.0.1:8080/v1/images/generations',
      'http://127.0.0.1:7860/sdapi/v1/txt2img',
      `${new URL(cloud).origin}/openai/deployments/image-deployment/images/generations?api-version=2025-04-01-preview`,
    ]) {
      await page.route(target, async route => {
        const request = route.request();
        const headers = {
          'Access-Control-Allow-Origin': origin,
          'Access-Control-Allow-Methods': 'POST',
          'Access-Control-Allow-Headers': 'api-key, content-type',
          'Access-Control-Allow-Private-Network': 'true',
        };
        if (request.method() === 'OPTIONS') {
          await route.fulfill({ status: 204, headers });
          return;
        }
        imageCalls.push({ target, authenticated: (await request.headerValue('api-key')) === key, body: request.postDataJSON() });
        await route.fulfill({ headers, json: target.endsWith('/txt2img') ? { images: [png] } : { data: [{ b64_json: png }] } });
      });
    }
    await task.selectOption('image');
    for (const [imageProvider, expected] of [
      ['local-image', /8080.*images\/generations/],
      ['stable-diffusion', /7860.*txt2img/],
      ['foundry-cloud', /azure\.com.*images\/generations/],
    ]) {
      await provider.selectOption(imageProvider);
      if (imageProvider === 'foundry-cloud') {
        await page.getByLabel('API adresi').fill(cloud);
        await keyInput.fill(key);
      }
      if (imageProvider !== 'stable-diffusion') await page.getByLabel('Model / dağıtım adı').fill('image-deployment');
      await page.getByLabel('Görsel tarifi').fill('A small test image.');
      await page.getByRole('button', { name: 'Görsel üret', exact: true }).click();
      await page.locator('#ai-status[data-state="ok"]').waitFor();
      assert.match(imageCalls.at(-1).target, expected);
      assert.equal(imageCalls.at(-1).body.prompt, 'A small test image.');
      assert.equal(imageCalls.at(-1).authenticated, imageProvider === 'foundry-cloud');
      assert.equal(await page.locator('#image-preview').evaluate(element => element.naturalWidth), 2);
    }
    const [image] = await Promise.all([
      page.waitForEvent('download'), page.getByRole('button', { name: 'Görseli indir' }).click(),
    ]);
    assert.equal(image.suggestedFilename(), 'dizgi-image.png');
    assert.equal((await readFile(await image.path()))[0], 137);
    await task.selectOption('chat');
    assert.equal(await provider.inputValue(), 'local-ai');

    if (!desktop && liveFoundry && liveModel) {
      bridge = createBridge({ origins: [origin], upstreams: { 'foundry-local': liveFoundry } });
      await new Promise((ok, reject) => {
        bridge.once('error', reject);
        bridge.listen(18473, '127.0.0.1', ok);
      });
      await provider.selectOption('foundry-local');
      await page.getByLabel('API adresi').fill(liveFoundry);
      await page.getByLabel('Bu sunucuya yerel köprü üzerinden bağlan').check();
      await page.getByLabel('Model / dağıtım adı').fill(liveModel);
      await page.getByLabel('Ne yapmak istiyorsunuz?').fill('Yalnızca Merhaba kelimesini yaz.');
      await page.getByRole('button', { name: 'Gönder', exact: true }).click();
      await page.locator('#ai-status[data-state="ok"]').waitFor({ timeout: 100000 });
      assert.match(await page.locator('#reply').textContent(), /Merhaba/i);
      console.log('Foundry Local answered via the browser and the loopback bridge.');
    }
  }

  assert.deepEqual(problems, []);
  assert.deepEqual(cspFailures, []);
  await page.getByRole('button', { name: 'AI panelini kapat' }).click();
  await page.getByRole('button', { name: 'Klasör', exact: true }).click();
  await page.getByLabel('Klasör adı').fill('bolumler');
  await page.getByRole('button', { name: 'Oluştur', exact: true }).click();
  await page.getByRole('button', { name: 'Dosya', exact: true }).click();
  await page.getByLabel('Dosya adı').fill('giris.tex');
  await page.getByRole('button', { name: 'Oluştur', exact: true }).click();
  await replace(String.raw`Multi-file section\newpage Another page`);
  assert.equal(await page.locator('#current-name').textContent(), 'bolumler/giris.tex');
  await page.locator('#file-tree').getByRole('button', { name: 'main.tex', exact: true }).click();
  await replace(String.raw`\documentclass{article}\begin{document}\input{bolumler/giris}\end{document}`);
  const starter = await page.locator('#active-project').textContent();
  await page.getByRole('button', { name: 'Projeler', exact: true }).click();
  await page.getByRole('button', { name: 'Yeni proje', exact: true }).click();
  await page.getByRole('textbox', { name: 'Proje adı', exact: true }).fill('İkinci çalışma');
  await page.getByRole('button', { name: 'Oluştur', exact: true }).click();
  await replace(String.raw`\documentclass{article}\begin{document}Project two\end{document}`);
  let releaseWorkers;
  const workerGate = new Promise(resolve => { releaseWorkers = resolve; });
  const workerFilter = '**/busytex/busytex_worker.js';
  await page.route(workerFilter, async route => { await workerGate; await route.continue(); });
  const tabs = page.locator('#project-tabs');
  try {
    await compile.click();
    await tabs.getByRole('button', { name: starter, exact: true }).click();
    await compile.click();
    await page.waitForFunction(() => document.querySelectorAll('.project-tab[data-state="busy"]').length === 2);
  } finally {
    releaseWorkers();
  }
  await page.locator('#compile-status[data-state="ok"]').waitFor({ timeout: 125000 });
  await canvas.waitFor();
  assert.equal(await count.textContent(), '1 / 2');
  assert.match(await page.locator('#log').textContent(), /bolumler\/giris\.tex/);
  if (process.env.DIZGI_CAPTURE && !desktop) await page.screenshot({ path: join('test-results', 'projects.png'), scale: 'css' });
  const [backup] = await Promise.all([
    page.waitForEvent('download'), page.getByRole('button', { name: 'Projeyi ZIP indir', exact: true }).click(),
  ]);
  assert.ok((await readFile(await backup.path())).subarray(0, 2).equals(Buffer.from('PK')));
  await tabs.getByRole('button', { name: 'İkinci çalışma', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('#page-count').value === '1 / 1');
  assert.match(await editor.textContent(), /Project two/);
  await page.reload();
  await page.locator('#project-tabs').getByRole('button', { name: starter, exact: true }).click();
  await page.locator('#file-tree').getByRole('button', { name: 'bolumler', exact: true }).click();
  await page.locator('#file-tree').getByRole('button', { name: 'giris.tex', exact: true }).click();
  assert.match(await editor.textContent(), /Multi-file section/);
  await page.getByRole('button', { name: 'Projeler', exact: true }).click();
  await page.locator('#project-zip').setInputFiles(await backup.path());
  await page.locator('#workspace-panels').waitFor();
  assert.equal(await page.locator('#project-tabs .project-tab').count(), 3);
  assert.deepEqual(problems, []);
  console.log(desktop ? 'Windows DPI, multi-project, PDF and AI workflows passed.' : 'Pages subpath, multi-project builds, PDF and AI workflows passed.');
} finally {
  await browser?.close();
  if (bridge) await new Promise(resolve => bridge.close(resolve));
  if (server) await new Promise(resolve => server.close(resolve));
}
