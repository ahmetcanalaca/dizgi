import { unzipSync, zipSync } from 'fflate';
import { InputError } from './i18n.mjs';

export const MAX_TEXT = 1024 * 1024;
export const MAX_IMAGE = 8 * MAX_TEXT;
export const MAX_PROJECT = 20 * MAX_TEXT;
const MAX_FILES = 240;
const MAX_FOLDERS = 160;
const macroFile = /\.(?:sty|cls|def|cfg|clo|fd|ldf)$/i;
const textFile = /\.(?:tex|bib|cls|sty|txt|def|cfg|clo|fd|ldf)$/i;
const imageFile = /\.(?:png|jpe?g)$/i;
const reserved = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

export const basename = path => path.slice(path.lastIndexOf('/') + 1);
export const parent = path => path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
export const isTex = path => /\.tex$/i.test(path);
export const isAsset = path => imageFile.test(path);

function invalidPath() {
  return new InputError('Dosya veya klasör adı geçersiz.', 'The file or folder name is invalid.');
}

function validPart(name) {
  return typeof name === 'string' && name.length <= 80 && name === name.trim() && !name.endsWith('.') &&
    /^[\p{L}\p{N}_-][\p{L}\p{N}\p{M} ._-]*$/u.test(name) && !reserved.test(name);
}

export function projectPath(path) {
  if (typeof path !== 'string' || path.length > 230 || !path.split('/').every(validPart)) throw invalidPath();
  return path;
}

export function leafName(value, defaultExtension = false) {
  let name = value.trim().normalize('NFC');
  if (defaultExtension && !name.includes('.')) name += '.tex';
  if (!validPart(name)) throw invalidPath();
  return name;
}

export function projectTitle(value) {
  const title = value.trim();
  if (!title || title.length > 90) throw new InputError('1–90 karakterli bir proje adı girin.', 'Enter a project name of 1–90 characters.');
  return title;
}

export function byteLength(content) {
  return typeof content === 'string' ? encoder.encode(content).length : content.byteLength;
}

function caseKey(path) {
  return path.normalize('NFC').toLowerCase();
}

function room(project, path, excluding = new Set()) {
  const key = caseKey(path);
  if ([...project.folders, ...Object.keys(project.files)].some(existing => !excluding.has(existing) && caseKey(existing) === key)) {
    throw new InputError('Bu konumda aynı adlı bir dosya veya klasör var.', 'This location already contains an item with that name.');
  }
}

function sizeError() {
  return new InputError('Proje boyut sınırı aşıldı (dosya başına 1 MB metin veya 8 MB görsel; proje başına 20 MB).', 'Project size limit exceeded (1 MB per text file or 8 MB per image; 20 MB per project).');
}

function checkContent(path, content) {
  if (!textFile.test(path) && !isAsset(path)) {
    throw new InputError('Bu LaTeX kaynak, paket veya görsel dosyası desteklenmiyor.', 'This LaTeX source, package, or image file is not supported.');
  }
  if (isAsset(path) ? !(content instanceof Uint8Array) : typeof content !== 'string') {
    throw new InputError('Dosya içeriği uzantısıyla eşleşmiyor.', 'The file content does not match its extension.');
  }
  if (byteLength(content) > (isAsset(path) ? MAX_IMAGE : MAX_TEXT)) throw sizeError();
  if (isAsset(path)) {
    const png = /\.png$/i.test(path);
    if (!(png ? [137, 80, 78, 71, 13, 10, 26, 10] : [255, 216, 255]).every((byte, index) => byte === content[index])) {
      throw new InputError('Geçerli bir PNG veya JPEG dosyası seçin.', 'Choose a valid PNG or JPEG file.');
    }
  }
}

export function newProject(title, source, filename = 'main.tex') {
  const main = projectPath(filename);
  if (!isTex(main) || parent(main)) throw invalidPath();
  checkContent(main, source);
  return { id: crypto.randomUUID(), title: projectTitle(title), main, active: main, folders: [], files: { [main]: source }, updated: Date.now() };
}

export function addFolder(project, path) {
  projectPath(path);
  room(project, path);
  if (parent(path) && !project.folders.includes(parent(path))) throw invalidPath();
  if (project.folders.length >= MAX_FOLDERS) throw new InputError('Proje klasör sınırına ulaştı.', 'This project has reached its folder limit.');
  project.folders.push(path);
}

export function addFile(project, path, content, replace = false) {
  projectPath(path);
  if (parent(path) && !project.folders.includes(parent(path))) throw invalidPath();
  checkContent(path, content);
  const exists = Object.hasOwn(project.files, path);
  if (!replace || !exists) room(project, path);
  const others = Object.entries(project.files).filter(([existing]) => existing !== path).map(([, value]) => value);
  if (others.length >= MAX_FILES) throw new InputError('Proje dosya sınırına ulaştı.', 'This project has reached its file limit.');
  if (others.reduce((sum, value) => sum + byteLength(value), byteLength(content)) > MAX_PROJECT) throw sizeError();
  project.files[path] = content;
}

function selection(project, from) {
  const folder = project.folders.includes(from);
  if (!folder && !Object.hasOwn(project.files, from)) throw invalidPath();
  const within = path => path === from || (folder && path.startsWith(`${from}/`));
  return {
    folder, within,
    folders: project.folders.filter(within),
    files: Object.keys(project.files).filter(within),
  };
}

export function renameItem(project, from, name) {
  const subtree = selection(project, from);
  const folder = parent(from);
  const to = projectPath(folder ? `${folder}/${name}` : name);
  if (from === to) return new Map();
  if (!subtree.folder && basename(from).split('.').pop().toLowerCase() !== basename(to).split('.').pop().toLowerCase()) {
    throw new InputError('Yeniden adlandırırken dosya uzantısını değiştirmeyin.', 'Keep the file extension when renaming.');
  }
  const paths = [...subtree.folders, ...subtree.files];
  const except = new Set(paths);
  const moves = new Map(paths.map(path => [path, projectPath(to + path.slice(from.length))]));
  for (const target of moves.values()) room(project, target, except);
  project.folders = project.folders.map(path => moves.get(path) ?? path);
  project.files = Object.fromEntries(Object.entries(project.files).map(([path, content]) => [moves.get(path) ?? path, content]));
  project.main = moves.get(project.main) ?? project.main;
  project.active = moves.get(project.active) ?? project.active;
  return moves;
}

export function removeItem(project, from) {
  const subtree = selection(project, from);
  if (subtree.within(project.main)) {
    throw new InputError('Önce başka bir .tex dosyasını ana belge yapın.', 'Set another .tex file as the main document first.');
  }
  project.folders = project.folders.filter(path => !subtree.within(path));
  for (const path of subtree.files) delete project.files[path];
  if (subtree.within(project.active)) project.active = project.main;
  return subtree.files;
}

export function validateProject(project) {
  if (!project || typeof project.id !== 'string' || typeof project.title !== 'string' || !Array.isArray(project.folders) ||
      !Number.isFinite(project.updated) || !project.files || typeof project.files !== 'object' || Array.isArray(project.files)) throw invalidPath();
  projectTitle(project.title);
  if (project.folders.length > MAX_FOLDERS || Object.keys(project.files).length > MAX_FILES) throw invalidPath();
  const seen = new Set();
  let size = 0;
  for (const path of [...project.folders, ...Object.keys(project.files)]) {
    projectPath(path);
    const key = caseKey(path);
    if (seen.has(key) || (parent(path) && !project.folders.includes(parent(path)))) throw invalidPath();
    seen.add(key);
    if (Object.hasOwn(project.files, path)) {
      checkContent(path, project.files[path]);
      size += byteLength(project.files[path]);
    }
  }
  if (size > MAX_PROJECT) throw sizeError();
  if (!isTex(project.main) || !Object.hasOwn(project.files, project.main) || !Object.hasOwn(project.files, project.active)) throw invalidPath();
  return project;
}

export function exportProject(project) {
  validateProject(project);
  const entries = Object.create(null);
  entries['.dizgi.json'] = encoder.encode(JSON.stringify({ title: project.title, main: project.main }));
  for (const folder of project.folders) entries[`${folder}/`] = new Uint8Array();
  for (const [path, content] of Object.entries(project.files)) entries[path] = typeof content === 'string' ? encoder.encode(content) : content;
  return zipSync(entries, { level: 4 });
}

export function importProject(bytes, title) {
  if (bytes.length > MAX_PROJECT + MAX_TEXT) throw sizeError();
  let size = 0;
  let count = 0;
  const names = new Set();
  const entries = unzipSync(bytes, {
    filter({ name, originalSize }) {
      if (name !== '.dizgi.json') {
        projectPath(name.replace(/\/$/, ''));
        if (!name.endsWith('/') && !textFile.test(name) && !isAsset(name)) {
          throw new InputError('ZIP paketinde desteklenmeyen dosya var.', 'The ZIP contains an unsupported file.');
        }
      }
      const key = caseKey(name);
      if (names.has(key) || ++count > MAX_FILES + MAX_FOLDERS + 1) throw invalidPath();
      names.add(key);
      size += originalSize;
      if (size > MAX_PROJECT || originalSize > (isAsset(name) ? MAX_IMAGE : MAX_TEXT)) throw sizeError();
      return true;
    },
  });
  const metadata = Object.hasOwn(entries, '.dizgi.json') ? JSON.parse(decoder.decode(entries['.dizgi.json'])) : {};
  const folders = new Set();
  const files = Object.create(null);
  for (const [path, content] of Object.entries(entries)) {
    if (path === '.dizgi.json') continue;
    for (let folder = path.endsWith('/') ? path.slice(0, -1) : parent(path); folder; folder = parent(folder)) folders.add(folder);
    if (!path.endsWith('/')) files[path] = isAsset(path) ? content : decoder.decode(content);
  }
  const main = [metadata?.main, 'main.tex', ...Object.keys(files)].find(path => isTex(path) && Object.hasOwn(files, path));
  if (!main) throw new InputError('ZIP paketinde bir .tex dosyası gerekli.', 'The ZIP must contain a .tex file.');
  return validateProject({
    id: crypto.randomUUID(), title: projectTitle(typeof metadata?.title === 'string' ? metadata.title : title),
    main, active: main, folders: [...folders], files, updated: Date.now(),
  });
}

export function readProjectFile(path, bytes) {
  const content = isAsset(path) ? new Uint8Array(bytes) : decoder.decode(bytes);
  checkContent(path, content);
  return content;
}

export function addMacroPackageZip(project, bytes) {
  if (bytes.length > MAX_PROJECT + MAX_TEXT) throw sizeError();
  const directory = parent(project.main);
  const names = new Set();
  let size = 0;
  const entries = unzipSync(bytes, {
    filter({ name, originalSize }) {
      if (!macroFile.test(name)) return false;
      projectPath(name);
      if (parent(name) && !/^tex\/(?:latex|generic)\//.test(name)) return false;
      const file = caseKey(basename(name));
      if (names.has(file) || names.size >= MAX_FILES) throw invalidPath();
      names.add(file);
      size += originalSize;
      if (size > MAX_PROJECT || originalSize > MAX_TEXT) throw sizeError();
      return true;
    },
  });
  if (!Object.keys(entries).some(path => /\.(?:sty|cls)$/i.test(path))) {
    throw new InputError('Kurulabilir .sty veya .cls dosyası içeren bir TDS ZIP seçin.', 'Choose a TDS ZIP with an installable .sty or .cls file.');
  }
  const updated = { ...project, files: { ...project.files } };
  for (const [source, bytes] of Object.entries(entries)) {
    const path = directory ? `${directory}/${basename(source)}` : basename(source);
    addFile(updated, path, readProjectFile(path, bytes));
  }
  project.files = updated.files;
  return names.size;
}
