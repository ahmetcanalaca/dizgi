import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, readdir, rename, stat, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { posix } from 'node:path';
import { gzipSync } from 'node:zlib';

const texmf = '/texmf/texmf-dist';
const mirror = 'https://mirror.math.princeton.edu/pub/CTAN/systems/texlive/tlnet/archive';
const lock = JSON.parse(await readFile(new URL('./texlive-extras.json', import.meta.url), 'utf8'));

async function hashMatches(path, expected) {
  const hash = createHash('sha256');
  try {
    for await (const chunk of createReadStream(path)) hash.update(chunk);
    return hash.digest('hex') === expected;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

async function unpack(cache, revision, sha256) {
  const name = revision.slice(0, revision.lastIndexOf('.r'));
  const archive = join(cache, `${name}.tar.xz`);
  if (!await hashMatches(archive, sha256)) {
    const temporary = `${archive}.download`;
    execFileSync('curl', ['-fsSL', '--retry', '2', '--output', temporary, `${mirror}/${revision}.tar.xz`], { stdio: 'inherit' });
    if (!await hashMatches(temporary, sha256)) throw new Error(`TeX Live package ${revision} does not match the pinned archive.`);
    await rename(temporary, archive);
  }
  const target = join(cache, `${name}-${sha256.slice(0, 12)}`);
  const marker = join(target, '.ready');
  const ready = await stat(marker).catch(error => { if (error.code !== 'ENOENT') throw error; });
  if (!ready) {
    await mkdir(target, { recursive: true });
    execFileSync('tar', ['-xf', archive, '-C', target], { stdio: 'inherit' });
    await writeFile(marker, '');
  }
  return target;
}

async function pathsIn(directory) {
  return (await readdir(directory, { recursive: true, withFileTypes: true }))
    .filter(entry => entry.isFile() && entry.name !== '.ready')
    .map(entry => relative(directory, join(entry.parentPath, entry.name)).split(sep).join('/')).sort();
}

function makeIndex(paths) {
  const directories = new Map();
  for (const path of paths) {
    const dir = posix.dirname(path);
    if (!directories.has(dir)) directories.set(dir, []);
    directories.get(dir).push(posix.basename(path));
  }
  return Buffer.from(
    '% ls-R -- filename database for kpathsea; do not change this line.\n' +
    [...directories].map(([dir, names]) => `\n./${dir === '.' ? '' : dir}:\n${names.join('\n')}\n`).join(''),
  );
}

function loader(name, entries, length, provides) {
  return `${provides.map(id => `// \\ProvidesPackage{${id}}\n`).join('')}
BusytexPipeline.preRun.push(function(Module) {
  const packageName = ${JSON.stringify(`${name}.data`)};
  const dependency = 'dizgi:' + packageName;
  Module.addRunDependency(dependency);
  (async () => {
    const url = BusytexPipeline.locateFile(packageName);
    const response = await fetch(url);
    if (!response.ok || !response.body) throw new Error(packageName + ' HTTP ' + response.status);
    const data = new Uint8Array(await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
    if (data.length !== ${length}) throw new Error('Incomplete ' + packageName);
    for (const [path, from, to] of ${JSON.stringify(entries)}) {
      Module.FS.mkdirTree(path.slice(0, path.lastIndexOf('/')));
      Module.FS.writeFile(path, data.subarray(from, to), { canOwn: true });
    }
  })().catch(error => {
    postMessage({ exception: 'Dizgi TeX support: ' + error.message });
  }).finally(() => Module.removeRunDependency(dependency));
});
`;
}

async function writePack(out, name, files, provides = []) {
  let length = 0;
  const entries = [];
  for (const [path, bytes] of files) {
    entries.push([`${texmf}/${path}`, length, length + bytes.length]);
    length += bytes.length;
  }
  const data = gzipSync(Buffer.concat([...files.values()], length), { level: 6 });
  await writeFile(join(out, `${name}.data`), data);
  await writeFile(join(out, `${name}.js`), loader(name, entries, length, provides));
  console.log(`${name}: ${files.size} files, ${Math.round(data.length / 1024)} KiB`);
}

export async function buildTexLiveExtras(cache, out, baseInventory) {
  const base = new Set(baseInventory.split(/\r?\n/).map(line => line.replace(/^build\/texlive-basic\/texmf-dist\//, '')));
  const packageCache = join(cache, 'latex-support');
  await mkdir(packageCache, { recursive: true });
  const extras = new Map();
  const provides = new Set();
  const fonts = new Map();
  for (const [revision, digest] of Object.entries(lock)) {
    const directory = await unpack(packageCache, revision, digest);
    const paths = await pathsIn(directory);
    if (revision.startsWith('cm-super.r')) {
      const latinMaps = paths.filter(path => /\/cm-super-(?:t1|ts1)\.map$/.test(path));
      const referenced = new Set();
      for (const path of latinMaps) {
        const map = await readFile(join(directory, path));
        fonts.set(path, map);
        for (const [, file] of map.toString().matchAll(/<([a-z0-9-]+\.pfb)\b/gi)) referenced.add(file);
      }
      for (const path of paths) {
        if (/\/cm-super-(?:t1|ts1)\.enc$/.test(path) || referenced.has(posix.basename(path))) {
          fonts.set(path, await readFile(join(directory, path)));
        }
      }
      if (!referenced.size) throw new Error('CM-Super maps were not found.');
      continue;
    }
    for (const path of paths) {
      if (base.has(path) || !/^(?:tex|bibtex|fonts|dvips|metapost)\//.test(path)) continue;
      const file = await readFile(join(directory, path));
      extras.set(path, file);
      if (path.endsWith('.sty')) provides.add(posix.basename(path, '.sty'));
    }
  }
  extras.set('ls-R', makeIndex([...extras.keys(), ...fonts.keys()]));
  await writePack(out, 'dizgi-latex-2026-v2', extras, [...provides]);
  await writePack(out, 'dizgi-cm-super-2026', fonts);
}
