import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { servePreview } from '../tools/preview.mjs';

const { server, url } = await servePreview();
let browser;
try {
  const executablePath = process.env.DIZGI_BROWSER || (process.platform === 'win32'
    ? join(process.env['ProgramFiles(x86)'], 'Microsoft', 'Edge', 'Application', 'msedge.exe')
    : undefined);
  browser = await chromium.launch({ executablePath });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const session = await context.newCDPSession(page);
  page.setDefaultTimeout(20000);
  await page.goto(url);
  await page.locator('#project-list .project-card-title').first().tap();
  const source = page.locator('#source-pane');
  const editor = page.getByRole('textbox', { name: 'LaTeX kaynak kodu' });
  const paper = page.locator('#paper-area');
  const pdf = page.locator('#pdf-pane');
  assert.ok(await source.isVisible());
  assert.ok(!(await pdf.isVisible()));
  await page.locator('#toggle-files').tap();
  assert.ok(await page.locator('#file-tree').isVisible());
  await page.locator('#file-tree').getByRole('button', { name: 'main.tex', exact: true }).tap();
  assert.ok(!(await page.locator('#file-tree').isVisible()));

  await editor.press('Control+a');
  await page.keyboard.insertText(String.raw`\documentclass[a4paper,12pt]{article}
\usepackage[margin=16mm]{geometry}
\usepackage[T1]{fontenc}
\usepackage{lmodern}
\usepackage{tcolorbox}
\definecolor{dizgiviolet}{HTML}{5433C7}
\begin{document}
\section*{Dizgi mobilde}
\begin{tcolorbox}[title=Proje notları,colframe=dizgiviolet,colback=dizgiviolet!6]
Bu PDF tarayıcıda derlendi. Önizlemeyi kaydırırken kaynak dosyası değişmez.
\end{tcolorbox}
\subsection*{Çalışma akışı}
\begin{itemize}
  \item Kaynak ile PDF görünümü arasında geçin.
  \item İki parmakla yalnızca PDF'yi yakınlaştırın.
  \item Sayfalar arasında kaydırarak ilerleyin.
\end{itemize}
\newpage
\section*{İkinci sayfa}
Okumaya devam etmek için yukarı kaydırın.
\end{document}`);
  const assistant = page.locator('#ai-panel');
  await page.locator('#open-ai').tap();
  assert.ok(await assistant.isVisible());
  assert.ok(!(await source.isVisible()));
  await page.locator('#source-scope').selectOption('lines');
  await page.locator('#source-first').fill('6');
  await page.locator('#source-last').fill('7');
  assert.match(await page.locator('#source-description').textContent(), /main\.tex · satır 6–7/);
  await page.locator('#jump-source').tap();
  assert.ok(await source.isVisible());
  assert.ok(!(await assistant.isVisible()));
  await page.locator('#mobile-ai').tap();
  await page.locator('#source-scope').selectOption('selection');
  assert.match(await page.locator('#source-description').textContent(), /main\.tex · satır 6–7/);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.locator('#provider').selectOption('browser-ai');
  await page.locator('#qwen-model').selectOption('qwen2.5-0.5b');
  assert.ok(await page.locator('#load-browser-model').isEnabled());
  assert.ok(await page.locator('.assistant-inner').evaluate(element => element.scrollWidth <= element.clientWidth));
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight + 1));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#close-ai').tap();
  assert.ok(await source.isVisible());
  assert.ok(await page.locator('#mobile-ai').isHidden());
  await page.locator('#compile').tap();
  await page.locator('#compile-status[data-state="ok"]').waitFor({ timeout: 125000 });
  assert.ok(await pdf.isVisible());
  assert.ok(!(await source.isVisible()));
  await page.locator('[data-page="1"] canvas').waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight + 1));
  const bounds = await paper.boundingBox();
  assert.ok(bounds.height > 420, `Only ${bounds.height}px left for the PDF`);
  const x = Math.round(bounds.x + bounds.width / 2);
  const y = Math.round(bounds.y + bounds.height / 2);
  const gesture = (type, points) => session.send('Input.dispatchTouchEvent', {
    type, touchPoints: points.map((point, id) => ({ x: point[0], y: point[1], id })),
  });
  const startScale = await page.locator('#pdf-scale').textContent();
  const startBrowserScale = await page.evaluate(() => visualViewport.scale);
  await gesture('touchStart', [[x - 30, y], [x + 30, y]]);
  await gesture('touchMove', [[x - 66, y], [x + 66, y]]);
  await gesture('touchMove', [[x - 85, y], [x + 85, y]]);
  await gesture('touchEnd', []);
  await page.waitForFunction(initial => parseFloat(document.querySelector('#pdf-scale').value) > parseFloat(initial), startScale);
  assert.equal(await page.evaluate(() => visualViewport.scale), startBrowserScale);
  await page.locator('#zoom-fit').selectOption('width');
  await page.locator('#zoom-fit').selectOption('page');
  await gesture('touchStart', [[x, y + 230]]);
  for (let offset = 180; offset >= -240; offset -= 35) await gesture('touchMove', [[x, y + offset]]);
  await gesture('touchEnd', []);
  await page.waitForFunction(() => document.querySelector('#page-count').value === '2 / 2');
  await page.locator('[data-page="2"] canvas').waitFor();
  await page.locator('#mobile-source').tap();
  assert.ok(await editor.isVisible());
  assert.match(await editor.textContent(), /Dizgi mobilde/);
  await page.locator('#mobile-pdf').tap();
  assert.ok(await pdf.isVisible());
  if (process.env.DIZGI_CAPTURE) {
    await mkdir('test-results', { recursive: true });
    await paper.evaluate(area => { area.scrollTop = 0; });
    await page.waitForFunction(() => document.querySelector('#page-count').value === '1 / 2');
    await page.locator('[data-page="1"] canvas').waitFor();
    await page.screenshot({ path: join('test-results', 'mobile-preview.png'), scale: 'css' });
  }
  console.log('Mobile source/assistant switching, range navigation, touch scroll and PDF pinch zoom passed.');
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
