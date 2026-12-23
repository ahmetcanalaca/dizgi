import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, cp, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTexLiveExtras } from './texlive-extras.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const cache = resolve(process.env.DIZGI_BUILD_CACHE || join(root, '.cache'));
const output = join(root, 'dist');
const modules = join(root, 'node_modules');
const release = 'assets-v1.4.1';
const archive = join(cache, 'busytex-assets.tar.gz');
const engineFiles = [
  'busytex.js', 'busytex.wasm', 'busytex_pipeline.js', 'busytex_worker.js', 'busytex_biber.js',
  'texlive-basic.js', 'texlive-basic.data', 'texlive-basic.txt', 'texlive-basic.profile',
  'texlive-basic.js.providespackage.txt', 'texmf.cnf', 'texmfrepo.txt', 'versions.txt',
];
const sourceFiles = [
  'package.json', 'package-lock.json', '.gitignore', '.github', 'src', 'site', 'tools',
  'desktop', 'tests', 'README.md', 'THIRD-PARTY.txt',
];

function command(file, args) {
  execFileSync(file, args, { cwd: root, stdio: 'inherit' });
}

await mkdir(cache, { recursive: true });
const engineDir = join(cache, release);
const expectedBytes = 521748902;
const expectedDigest = '4f63731fe4ec9238d877846074ab424350add6f6e956944def389e6752d2c78b';

async function checkArchive(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  if (hash.digest('hex') !== expectedDigest) {
    throw new Error('TeX Live arşivinin özeti resmi sürümle eşleşmiyor.');
  }
}
let unpacked = true;
for (const name of engineFiles) {
  try {
    if (!(await stat(join(engineDir, 'busytex', name))).size) unpacked = false;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    unpacked = false;
  }
}
if (!unpacked) {
  const initial = await stat(archive).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (initial?.size !== expectedBytes) {
    const download = `${archive}.download`;
    console.log('İlk derleme: TeX Live motor arşivi indiriliyor.');
    command('curl', [
      '--fail', '--location', '--silent', '--show-error', '--retry', '2', '--output', download,
      `https://github.com/TeXlyre/texlyre-busytex/releases/download/${release}/busytex-assets.tar.gz`,
    ]);
    if ((await stat(download)).size !== expectedBytes) throw new Error('TeX Live motor arşivi eksik veya değişmiş.');
    await checkArchive(download);
    await rename(download, archive);
  }
  await checkArchive(archive);
  await mkdir(engineDir, { recursive: true });
  command('tar', ['-xzf', archive, '-C', engineDir, ...engineFiles.map(name => `busytex/${name}`)]);
}

await rm(output, { recursive: true, force: true });
await cp(join(root, 'site'), output, { recursive: true });
await writeFile(join(output, '.nojekyll'), '');
await mkdir(join(output, 'busytex'));
for (const name of engineFiles) await copyFile(join(engineDir, 'busytex', name), join(output, 'busytex', name));
await buildTexLiveExtras(cache, join(output, 'busytex'), await readFile(join(output, 'busytex', 'texlive-basic.txt'), 'utf8'));

const pdf = join(modules, 'pdfjs-dist');
const pdfOut = join(output, 'pdf');
await mkdir(pdfOut);
for (const name of ['pdf', 'pdf.worker']) {
  await copyFile(join(pdf, 'build', `${name}.min.mjs`), join(pdfOut, `${name}.mjs`));
}
for (const name of ['cmaps', 'standard_fonts', 'wasm']) {
  await cp(join(pdf, name), join(pdfOut, name), { recursive: true });
}
const aiOut = join(output, 'ai');
await mkdir(aiOut);
await copyFile(join(modules, '@wllama', 'wllama', 'esm', 'single-thread', 'wllama.wasm'), join(aiOut, 'wllama.wasm'));

const lock = JSON.parse(await readFile(join(root, 'package-lock.json'), 'utf8'));
const licenses = join(output, 'licenses');
await mkdir(licenses);
for (const [path, metadata] of Object.entries(lock.packages)) {
  if (!path || metadata.dev || metadata.optional) continue;
  const directory = join(root, path);
  for (const name of await readdir(directory)) {
    if (/^(licen[cs]e|notice|copying)([.-]|$)/i.test(name)) {
      const target = join(licenses, path.replace(/node_modules[/\\]/g, '').replace(/[/\\]/g, '_'), name);
      await mkdir(dirname(target), { recursive: true });
      await copyFile(join(directory, name), target);
    }
  }
}
await copyFile(join(modules, 'texlyre-busytex', 'LICENSE'), join(output, 'LICENSE.txt'));
await copyFile(join(root, 'THIRD-PARTY.txt'), join(output, 'THIRD-PARTY.txt'));
const readme = await readFile(join(root, 'README.md'), 'utf8');
await writeFile(join(output, 'README.md'), readme.replaceAll('](site/', '](').replaceAll('](tools/texlive-extras.json)', '](texlive-extras.json)'));
await copyFile(join(root, 'tools', 'texlive-extras.json'), join(output, 'texlive-extras.json'));
const screenshots = join(root, 'screenshots');
if (await stat(screenshots).catch(error => { if (error.code !== 'ENOENT') throw error; })) {
  await cp(screenshots, join(output, 'screenshots'), { recursive: true });
  sourceFiles.push('screenshots');
}

const shared = { absWorkingDir: root, bundle: true, format: 'esm', legalComments: 'eof' };
await Promise.all([
  build({ ...shared, entryPoints: ['src/app.mjs'], outfile: join(output, 'app.js'), target: ['es2022'], minify: true, external: ['./pdf/pdf.mjs'] }),
  // Wllama's URL helper normally reads the window document, which does not exist in the model worker.
  build({ ...shared, entryPoints: ['src/qwen-worker.mjs'], outfile: join(aiOut, 'qwen-worker.js'), target: ['es2022'], minify: true, define: { 'document.baseURI': 'globalThis.location.href' } }),
  build({ ...shared, entryPoints: ['tools/bridge.mjs'], outfile: join(output, 'kopru.mjs'), platform: 'node', target: ['node22'] }),
]);
command('tar', [
  '-czf', join(output, 'Dizgi-Kaynak.tar.gz'), '-C', root, ...sourceFiles,
  '-C', join(modules, 'texlyre-busytex'), 'LICENSE',
]);

const fileLimit = 100 * 1024 * 1024;
for (const entry of await readdir(output, { recursive: true, withFileTypes: true })) {
  if (entry.isFile() && (await stat(join(entry.parentPath, entry.name))).size >= fileLimit) {
    throw new Error(`GitHub dosya sınırı aşıldı: ${entry.name}`);
  }
}
console.log('GitHub Pages çıktısı: dist/');
