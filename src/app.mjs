/*! Created by Ahmetcan Alaca in December 2026. GitHub: https://github.com/ahmetcanalaca */
import { basicSetup, EditorView } from 'codemirror';
import { StreamLanguage, HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { stex } from '@codemirror/legacy-modes/mode/stex';
import { ChangeSet, Compartment, EditorState, Text } from '@codemirror/state';
import { tags } from '@lezer/highlight';
import { attachAssistant } from './ai-panel.mjs';
import { createCompiler } from './compiler.mjs';
import { attribute, InputError, language, setLanguage, t, text } from './i18n.mjs';
import { attachPreview } from './preview.mjs';
import {
  addFile, addFolder, addMacroPackageZip, basename, exportProject, importProject, isAsset, isTex, leafName, MAX_IMAGE, MAX_PROJECT, MAX_TEXT,
  newProject, parent, projectTitle, readProjectFile, removeItem, renameItem, validateProject,
} from './project.mjs';
import { loadDeployment } from './deployment.mjs';
import { createPreferenceStore } from './preference-store.mjs';
import { createProjectStore } from './project-store.mjs';
import { englishTemplates, templates } from './templates.mjs';
import { texFailure } from './tex-diagnostics.mjs';
import { namePrompt, renderFiles, renderProjectList, renderProjectTabs } from './workspace-ui.mjs';

const byId = id => document.getElementById(id);
const deployment = await loadDeployment(location.href);
const preferences = createPreferenceStore(deployment);
const draftStatus = byId('draft-status');
const libraryStatus = byId('library-status');
const compileStatus = byId('compile-status');
const compileButton = byId('compile');
const stopButton = byId('stop');
const log = byId('log');
const logPanel = byId('log-panel');
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
const phone = matchMedia('(max-width: 780px)');
const workspace = byId('workspace-split');
const assistantPane = byId('ai-panel');
const assistantLauncher = byId('open-ai');
const themeCompartment = new Compartment();
const languageCompartment = new Compartment();
const records = new Map();
const openIds = [];
const askName = namePrompt();
let store;
let current;
let mountedPreview;
let assetUrl;

function storageError() {
  message(libraryStatus, 'Tarayıcı ayarları kaydedilemedi.', 'Browser preferences could not be saved.', 'error');
}

function readStorage(name) {
  try {
    return preferences.get(name);
  } catch {
    storageError();
    return null;
  }
}

function writeStorage(name, value) {
  try {
    preferences.set(name, value);
  } catch {
    storageError();
  }
}

function showStoragePolicy() {
  if (deployment.persistent) return;
  const tr = deployment.allowed
    ? 'Bu adres proje verilerini kalıcı olarak açmayacak: GitHub Pages kökeni paylaşılabilir. Çalışmayı ZIP olarak yedekleyin veya Dizgi için özel bir köken kullanın.'
    : 'Dağıtım adresi izin listesiyle eşleşmiyor ya da yapılandırma eksik. Kalıcı proje ve tercih verilerine erişilmeyecek; çalışmayı ZIP olarak yedekleyin.';
  const en = deployment.allowed
    ? 'This address will not open project data persistently because a GitHub Pages origin can be shared. Back up work as ZIP or use a dedicated origin for Dizgi.'
    : 'The deployment URL does not match the allowlist, or its configuration is unavailable. Persistent project and preference data will not be accessed; back up work as ZIP.';
  message(libraryStatus, tr, en, 'error');
  message(draftStatus, tr, en, 'error');
}

function message(element, tr, en, kind = 'idle') {
  element.dataset.state = kind;
  text(element, tr, en);
}

function projectError(error) {
  const element = current ? draftStatus : libraryStatus;
  if (error instanceof InputError) message(element, error.message, error.english, 'error');
  else {
    console.warn('Dizgi project operation failed:', error);
    message(element, 'Proje işlemi tamamlanamadı. Dosya biçimini veya tarayıcı depolamasını kontrol edin.', 'The project operation failed. Check the file format or browser storage.', 'error');
  }
}

function save(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function languageTemplates() {
  return language === 'en' ? englishTemplates : templates;
}

function themeExtensions(dark) {
  const color = dark ? ['#d3c4ff', '#abc6dd', '#ffccaa', '#99e0cd'] : ['#45269d', '#4b566c', '#823417', '#12604e'];
  return [
    EditorView.theme({}, { dark }),
    syntaxHighlighting(HighlightStyle.define([
      { tag: [tags.keyword, tags.function(tags.variableName), tags.definition(tags.variableName)], color: color[0] },
      { tag: tags.comment, color: color[1], fontStyle: 'italic' },
      { tag: [tags.string, tags.number, tags.atom], color: color[2] },
      { tag: [tags.bracket, tags.operator, tags.special(tags.variableName)], color: color[3] },
    ])),
  ];
}

function editorLocale() {
  return EditorView.contentAttributes.of({ 'aria-label': t('LaTeX kaynak kodu', 'LaTeX source code'), spellcheck: 'false' });
}

function editorTheme() {
  return themeExtensions(document.documentElement.dataset.theme === 'dark');
}

const editor = new EditorView({ parent: byId('editor') });
const editorExtensions = [
  basicSetup,
  EditorView.lineWrapping,
  languageCompartment.of(editorLocale()),
  StreamLanguage.define(stex),
  themeCompartment.of(editorTheme()),
  EditorView.updateListener.of(update => {
    if (!current || isAsset(current.project.active)) return;
    if (update.docChanged) {
      const path = current.project.active;
      current.project.files[path] = update.state.doc.toString();
      current.editors.set(path, update.state);
      current.sourceVersions.delete(path);
      changed(current);
    }
    if (update.docChanged || update.selectionSet) assistant.refreshReference();
  }),
];

function setTheme(next) {
  const dark = next === 'dark';
  document.documentElement.dataset.theme = next;
  attribute(byId('theme'), 'aria-label', dark ? 'Beyaz temaya geç' : 'Siyah temaya geç', dark ? 'Switch to light theme' : 'Switch to dark theme');
  attribute(byId('theme'), 'title', 'Tema değiştir', 'Change theme');
  if (current && !isAsset(current.project.active)) editor.dispatch({ effects: themeCompartment.reconfigure(editorTheme()) });
}

const preview = attachPreview(save, (tr, en) => {
  if (current) setRunState(current, 'error', tr, en);
});

function expandParents(record, path) {
  for (let folder = parent(path); folder; folder = parent(folder)) record.expanded.add(folder);
}

function putRecord(project) {
  const record = {
    project, selected: project.active, expanded: new Set(), editors: new Map(), sourceVersions: new Map(), revision: 0,
    status: ['idle', 'Derlemeye hazır', 'Ready to compile'],
    log: ['Henüz derleme yapılmadı.', 'No compilation yet.'],
  };
  records.set(project.id, record);
  expandParents(record, project.active);
  return record;
}

function persist(record) {
  clearTimeout(record.timer);
  record.timer = undefined;
  if (!record.dirty || !records.has(record.project.id)) return;
  if (!store) {
    if (current === record) message(draftStatus, 'Yerel kayıt yok. Projeyi ZIP olarak indirin.', 'Local storage unavailable. Download the project as ZIP.', 'error');
    return;
  }
  if (!store.persistent) {
    record.dirty = false;
    if (current === record) message(draftStatus, 'Bu çalışma yalnız açık sekmede tutuluyor. Projeyi ZIP olarak yedekleyin.', 'This work stays only in the open tab. Back it up as ZIP.', 'error');
    return;
  }
  try {
    validateProject(record.project);
    record.dirty = false;
    void store.put(record.project).then(() => {
      if (current === record && !record.dirty) message(draftStatus, 'Proje bu cihazda kaydedildi.', 'Project saved on this device.', 'ok');
    }).catch(error => {
      record.dirty = true;
      if (current === record || !current) projectError(error);
      else console.warn('Dizgi could not save a background project:', error);
    });
  } catch (error) {
    if (current === record) projectError(error);
    else console.warn('Dizgi could not save a background project:', error);
  }
}

function changed(record, content = true) {
  record.dirty = true;
  if (content) {
    record.revision++;
    record.project.updated = Date.now();
    if (current === record) preview.setStale(record.output?.revision !== record.revision);
  }
  clearTimeout(record.timer);
  record.timer = setTimeout(() => persist(record), 300);
}

function setRunState(record, state, tr, en) {
  record.status = [state, tr, en];
  if (current === record) message(compileStatus, tr, en, state);
}

function setCompileLog(record, tr, en = tr) {
  record.log = [tr, en];
  if (current === record) text(log, tr, en);
}

function showDiagnostic(record) {
  const failure = record.diagnostic;
  byId('diagnostic').hidden = !failure || failure.kind === 'unknown';
  byId('add-package').hidden = failure?.kind !== 'package';
  if (!failure) return;
  const title = byId('diagnostic-title');
  const help = byId('diagnostic-help');
  if (failure.kind === 'package') {
    text(title, `Eksik paket dosyası: ${failure.name}`, `Missing package file: ${failure.name}`);
    text(help, 'Paketin TDS ZIP arşivini ekleyin veya çalışma dosyasını ana .tex ile aynı klasöre koyun. Ardından yeniden derleyin.', 'Add the package’s TDS ZIP, or put its runtime file next to the main .tex file. Then compile again.');
  } else if (failure.kind === 'file') {
    text(title, `Dosya bulunamadı: ${failure.name}`, `File not found: ${failure.name}`);
    text(help, 'Dosyayı projeye ekleyin veya ana belgeye göre belirtilen yolu ve büyük/küçük harfleri kontrol edin.', 'Add the file to the project, or check its path relative to the main document and verify the spelling and case.');
  } else if (failure.kind === 'font') {
    text(title, `Yazı tipi dosyası bulunamadı: ${failure.name}`, `Font file not found: ${failure.name}`);
    text(help, 'Belgenin kullandığı yazı tipini kontrol edin. T1 için Dizgi, Latin Modern ve CM-Super dosyalarını sağlar.', 'Check the font requested by the document. Dizgi includes Latin Modern and CM-Super files for T1.');
  } else if (failure.kind === 'latex') {
    text(title, failure.line ? `LaTeX hatası · satır ${failure.line}` : 'LaTeX hatası', failure.line ? `LaTeX error · line ${failure.line}` : 'LaTeX error');
    text(help, failure.detail, failure.detail);
  }
}

function decorateWorkbench() {
  if (!current) return;
  const [kind, tr, en] = current.status;
  message(compileStatus, tr, en, kind);
  text(log, ...current.log);
  showDiagnostic(current);
  logPanel.open = Boolean(current.logOpen);
  compileButton.disabled = Boolean(current.job);
  stopButton.hidden = !current.job;
  byId('active-project').textContent = current.project.title;
}

function captureEditor() {
  if (current && !isAsset(current.project.active) && !byId('editor').hidden) {
    current.editors.set(current.project.active, editor.state);
  }
}

function mime(path) {
  return /\.png$/i.test(path) ? 'image/png' : isAsset(path) ? 'image/jpeg' : 'text/plain;charset=utf-8';
}

function paintEditor(record) {
  const path = record.project.active;
  const image = byId('asset-image');
  byId('current-name').textContent = path;
  byId('current-name').title = path;
  if (assetUrl) {
    URL.revokeObjectURL(assetUrl);
    assetUrl = undefined;
    image.removeAttribute('src');
  }
  const asset = isAsset(path);
  byId('asset-view').hidden = !asset;
  byId('editor').hidden = asset;
  byId('template').disabled = !isTex(path);
  if (asset) {
    assetUrl = URL.createObjectURL(new Blob([record.project.files[path]], { type: mime(path) }));
    image.src = assetUrl;
    image.alt = basename(path);
    return;
  }
  editor.setState(record.editors.get(path) ?? EditorState.create({ doc: record.project.files[path], extensions: editorExtensions }));
  editor.dispatch({ effects: [themeCompartment.reconfigure(editorTheme()), languageCompartment.reconfigure(editorLocale())] });
}

async function showPdf(record, clear) {
  mountedPreview?.abort();
  if (clear) preview.clear();
  if (!record.output) return;
  const controller = new AbortController();
  mountedPreview = controller;
  const { bytes, name } = record.output;
  try {
    await preview.load(bytes, name, controller.signal);
    if (current === record && !controller.signal.aborted) preview.setStale(record.output.revision !== record.revision);
  } catch (error) {
    if (controller.signal.aborted || current !== record) return;
    console.warn('Dizgi PDF preview failed:', error);
    setRunState(record, 'error', 'PDF önizlemesi açılmadı.', 'Could not open the PDF preview.');
  } finally {
    if (mountedPreview === controller) mountedPreview = undefined;
  }
}

function rememberTabs() {
  writeStorage('tabs', JSON.stringify({ open: openIds, active: current?.project.id }));
}

function renderTabs() {
  renderProjectTabs(openIds.map(id => records.get(id)), current?.project.id, { open: openProject, close: closeProject });
}

function renderLibrary() {
  renderProjectList([...records.values()].sort((a, b) => b.project.updated - a.project.updated),
    { open: openProject, rename: renameProject, download: downloadProject, remove: deleteProject });
}

function chooseFile(record, path) {
  if (record.project.active !== path) {
    captureEditor();
    record.project.active = path;
    paintEditor(record);
    changed(record, false);
  }
  record.selected = path;
  expandParents(record, path);
  renderTree();
  if (phone.matches) setWorkspaceView('source');
}

function renderTree() {
  if (!current) return;
  const record = current;
  renderFiles(record, {
    select(path, folder) {
      if (!folder) chooseFile(record, path);
      else {
        record.selected = path;
        if (record.expanded.has(path)) record.expanded.delete(path);
        else if (path) record.expanded.add(path);
        renderTree();
      }
    },
  });
  assistant.refreshFiles();
}

function setWorkbench(open) {
  byId('project-home').hidden = open;
  byId('workspace-panels').hidden = !open;
  byId('projects-home').setAttribute('aria-pressed', String(!open));
  compileButton.hidden = !open;
  assistantLauncher.hidden = !open;
  if (!open) stopButton.hidden = true;
}

function openProject(id) {
  const record = records.get(id);
  if (!record || current === record) return;
  captureEditor();
  if (current) persist(current);
  current = record;
  if (!openIds.includes(id)) openIds.push(id);
  setWorkbench(true);
  assistant.resetProject();
  if (phone.matches) setWorkspaceView('source');
  if (store?.persistent) message(draftStatus, 'Proje bu cihazda', 'Project stays on this device');
  else showStoragePolicy();
  paintEditor(record);
  decorateWorkbench();
  renderTree();
  renderTabs();
  rememberTabs();
  void showPdf(record, true);
}

function showLibrary() {
  captureEditor();
  if (current) persist(current);
  current = undefined;
  assistant.resetProject();
  closeAssistant(false);
  mountedPreview?.abort();
  preview.clear();
  setWorkbench(false);
  renderTabs();
  renderLibrary();
  rememberTabs();
}

function closeProject(id) {
  const index = openIds.indexOf(id);
  if (index < 0) return;
  const record = records.get(id);
  openIds.splice(index, 1);
  record.job?.abort();
  persist(record);
  if (current === record) {
    if (openIds.length) openProject(openIds[Math.min(index, openIds.length - 1)]);
    else showLibrary();
  } else {
    renderTabs();
    rememberTabs();
  }
}

function downloadProject(id) {
  const { project } = records.get(id);
  try {
    save(new Blob([exportProject(project)], { type: 'application/zip' }), `${project.title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')}.zip`);
  } catch (error) {
    projectError(error);
  }
}

function renameProject(id) {
  const record = records.get(id);
  askName({
    title: ['Proje adını değiştir', 'Rename project'], label: ['Proje adı', 'Project name'], initial: record.project.title,
    submit: ['Kaydet', 'Save'],
  }, value => {
    record.project.title = projectTitle(value);
    record.project.updated = Date.now();
    changed(record, false);
    persist(record);
    renderLibrary();
    renderTabs();
  });
}

async function deleteProject(id) {
  const record = records.get(id);
  if (!confirm(t(`“${record.project.title}” projesi ve dosyaları silinsin mi?`, `Delete “${record.project.title}” and its files?`))) return;
  try {
    await store?.remove(id);
    clearTimeout(record.timer);
    record.dirty = false;
    closeProject(id);
    records.delete(id);
    renderLibrary();
  } catch (error) {
    projectError(error);
  }
}

const selectedFolder = record => record.project.folders.includes(record.selected) ? record.selected : parent(record.selected);
const childPath = (folder, leaf) => folder ? `${folder}/${leaf}` : leaf;

function addItem(folder) {
  if (!current) return;
  const record = current;
  const directory = selectedFolder(record);
  askName({
    title: folder ? ['Yeni klasör', 'New folder'] : ['Yeni dosya', 'New file'],
    label: folder ? ['Klasör adı', 'Folder name'] : ['Dosya adı', 'File name'],
    context: [directory || 'Proje kökü', directory || 'Project root'],
    initial: folder ? '' : 'bolum.tex',
  }, value => {
    const path = childPath(directory, leafName(value, !folder));
    if (folder) {
      addFolder(record.project, path);
      record.selected = path;
      expandParents(record, path);
      record.expanded.add(path);
    } else {
      addFile(record.project, path, '');
      chooseFile(record, path);
    }
    changed(record);
    renderTree();
  });
}

byId('projects-home').addEventListener('click', showLibrary);
byId('new-project').addEventListener('click', () => {
  askName({ title: ['Yeni proje', 'New project'], label: ['Proje adı', 'Project name'] }, value => {
    const record = putRecord(newProject(value, languageTemplates().blank));
    changed(record);
    openProject(record.project.id);
  });
});
const zipInput = byId('project-zip');
byId('import-project').addEventListener('click', () => zipInput.click());
zipInput.addEventListener('change', async () => {
  const file = zipInput.files?.[0];
  zipInput.value = '';
  if (!file) return;
  try {
    if (file.size > MAX_PROJECT + MAX_TEXT) throw new InputError('ZIP dosyası fazla büyük.', 'The ZIP is too large.');
    const project = importProject(new Uint8Array(await file.arrayBuffer()), file.name.replace(/\.zip$/i, '').slice(0, 90));
    const record = putRecord(project);
    changed(record);
    openProject(project.id);
  } catch (error) {
    projectError(error);
  }
});

byId('new-file').addEventListener('click', () => addItem(false));
byId('new-folder').addEventListener('click', () => addItem(true));
byId('export-project').addEventListener('click', () => { if (current) downloadProject(current.project.id); });
byId('make-main').addEventListener('click', () => {
  if (!current || !isTex(current.selected) || !Object.hasOwn(current.project.files, current.selected)) return;
  current.project.main = current.selected;
  changed(current);
  renderTree();
});
byId('rename-file').addEventListener('click', () => {
  if (!current?.selected) return;
  const record = current;
  const from = current.selected;
  captureEditor();
  askName({
    title: ['Yeniden adlandır', 'Rename'], label: ['Yeni ad', 'New name'], initial: basename(from),
    context: ['Belgede bu dosyaya verilen yolları gerekirse güncelleyin.', 'Update references to this path in your document if needed.'],
    submit: ['Kaydet', 'Save'],
  }, value => {
    const moves = renameItem(record.project, from, leafName(value));
    if (!moves.size) return;
    const editors = new Map();
    for (const [path, state] of record.editors) editors.set(moves.get(path) ?? path, state);
    record.editors = editors;
    for (const path of moves.keys()) record.sourceVersions.delete(path);
    record.expanded = new Set([...record.expanded].map(path => moves.get(path) ?? path));
    record.selected = moves.get(from);
    paintEditor(record);
    changed(record);
    renderTree();
  });
});
byId('delete-file').addEventListener('click', () => {
  if (!current?.selected) return;
  const path = current.selected;
  if (!confirm(t(`“${path}” ve varsa altındaki dosyalar silinsin mi?`, `Delete “${path}” and any files inside it?`))) return;
  try {
    const previous = current.project.active;
    for (const removed of removeItem(current.project, path)) {
      current.editors.delete(removed);
      current.sourceVersions.delete(removed);
    }
    current.selected = current.project.active;
    if (previous !== current.project.active) paintEditor(current);
    changed(current);
    renderTree();
  } catch (error) {
    projectError(error);
  }
});

const fileInput = byId('tex-file');
const packageInput = byId('package-zip');
byId('add-package').addEventListener('click', () => packageInput.click());
packageInput.addEventListener('change', async () => {
  const zip = packageInput.files?.[0];
  packageInput.value = '';
  const record = current;
  if (!record || !zip) return;
  try {
    if (zip.size > MAX_PROJECT + MAX_TEXT) throw new InputError('Paket ZIP’i fazla büyük.', 'The package ZIP is too large.');
    const bytes = new Uint8Array(await zip.arrayBuffer());
    if (!records.has(record.project.id)) return;
    const count = addMacroPackageZip(record.project, bytes);
    changed(record);
    if (current === record) {
      renderTree();
      message(draftStatus, `${count} paket dosyası eklendi. Yeniden derleyin.`, `Added ${count} package files. Compile again.`, 'ok');
    }
  } catch (error) {
    projectError(error);
  }
});
byId('open-tex').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', async () => {
  const file = fileInput.files?.[0];
  fileInput.value = '';
  const record = current;
  if (!record || !file) return;
  try {
    const path = childPath(selectedFolder(record), leafName(file.name));
    if (file.size > (isAsset(path) ? MAX_IMAGE : MAX_TEXT)) throw new InputError('Dosya fazla büyük.', 'The file is too large.');
    const replace = Object.hasOwn(record.project.files, path);
    if (replace && !confirm(t(`“${path}” değiştirilsin mi?`, `Replace “${path}”?`))) return;
    const value = readProjectFile(path, await file.arrayBuffer());
    if (!records.has(record.project.id)) return;
    addFile(record.project, path, value, replace);
    record.editors.delete(path);
    record.sourceVersions.delete(path);
    if (record === current) {
      if (record.project.active === path) paintEditor(record);
      chooseFile(record, path);
    }
    changed(record);
  } catch (error) {
    projectError(error);
  }
});
byId('save-tex').addEventListener('click', () => {
  if (!current) return;
  const path = current.project.active;
  save(new Blob([current.project.files[path]], { type: mime(path) }), basename(path));
});
byId('template').addEventListener('change', event => {
  const choice = event.target.value;
  event.target.value = '';
  if (!current || !isTex(current.project.active) || !Object.hasOwn(languageTemplates(), choice)) return;
  if (!confirm(t('Şablon yalnızca etkin dosyanın içeriğinin yerini alsın mı?', 'Replace only the active file’s contents with this template?'))) return;
  editor.dispatch({
    changes: { from: 0, to: editor.state.doc.length, insert: languageTemplates()[choice] },
    selection: { anchor: 0 }, scrollIntoView: true,
  });
  editor.focus();
});

function setFiles(open) {
  byId('files-pane').hidden = !open;
  byId('toggle-files').setAttribute('aria-expanded', String(open));
}
function setWorkspaceView(view) {
  workspace.dataset.mobileView = view;
  const visible = !phone.matches && view === 'source' ? 'pdf' : view;
  for (const name of ['source', 'pdf', 'ai']) byId(`mobile-${name}`).setAttribute('aria-pressed', String(visible === name));
  assistantLauncher.setAttribute('aria-expanded', String(view === 'ai'));
  if (phone.matches) setFiles(false);
}
function closeAssistant(returnFocus = true) {
  if (assistantPane.hidden) return;
  assistant.cancel();
  assistantPane.hidden = byId('mobile-ai').hidden = true;
  if (workspace.dataset.mobileView === 'ai') setWorkspaceView('source');
  if (returnFocus) assistantLauncher.focus();
}
function restoreFilePane() {
  setFiles(!phone.matches && readStorage('files') !== '0');
}
restoreFilePane();
phone.addEventListener('change', () => {
  setWorkspaceView(workspace.dataset.mobileView);
  restoreFilePane();
});
for (const name of ['source', 'pdf', 'ai']) byId(`mobile-${name}`).addEventListener('click', () => setWorkspaceView(name));
assistantLauncher.addEventListener('click', () => {
  assistantPane.hidden = byId('mobile-ai').hidden = false;
  setWorkspaceView('ai');
  assistant.refreshFiles();
  byId('ai-task').focus();
});
byId('close-ai').addEventListener('click', () => closeAssistant());
assistantPane.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !event.defaultPrevented) {
    event.preventDefault();
    closeAssistant();
  }
});
byId('toggle-files').addEventListener('click', () => {
  const open = byId('files-pane').hidden;
  setFiles(open);
  if (!phone.matches) writeStorage('files', open ? '1' : '0');
});

async function runCompile() {
  const record = current;
  if (!record || record.job) return;
  if ([...records.values()].filter(item => item.job).length >= 2) {
    setRunState(record, 'idle', 'İki derleme zaten çalışıyor. Birinin bitmesini bekleyin.', 'Two builds are running. Wait for one to finish.');
    return;
  }
  const { main, files } = record.project;
  try {
    validateProject(record.project);
    if (!files[main].trim()) throw new InputError('Ana .tex dosyası boş.', 'The main .tex file is empty.');
  } catch (error) {
    setRunState(record, 'error', error.message, error.english);
    return;
  }
  const revision = record.revision;
  const controller = new AbortController();
  record.job = controller;
  const timeout = setTimeout(() => controller.abort('timeout'), 130000);
  const compile = createCompiler(({ percent }) => {
    if (!controller.signal.aborted && percent < 100) {
      setRunState(record, 'busy', `TeX Live hazırlanıyor · %${percent}`, `Loading TeX Live · ${percent}%`);
    }
  }, () => setRunState(record, 'busy', 'CM-Super yazı tipleri yükleniyor; derleme yeniden deneniyor.', 'Loading CM-Super fonts and retrying compilation.'));
  record.diagnostic = undefined;
  setCompileLog(record, 'pdfLaTeX başlatılıyor…', 'Starting pdfLaTeX…');
  setRunState(record, 'busy', 'Derleniyor', 'Compiling');
  decorateWorkbench();
  renderTabs();
  try {
    const additionalFiles = Object.entries(files).filter(([path]) => path !== main).map(([path, content]) => ({ path, content }));
    const result = await compile({ input: files[main], mainTexPath: main, additionalFiles }, controller.signal);
    const output = result.log?.slice(-65000);
    setCompileLog(record, output || `pdfLaTeX çıkış kodu: ${result.exitCode}`, output || `pdfLaTeX exit code: ${result.exitCode}`);
    if (!result.success || !result.pdf?.length) {
      record.logOpen = true;
      if (current === record && phone.matches && workspace.dataset.mobileView !== 'ai') setWorkspaceView('source');
      const failure = record.diagnostic = texFailure(result);
      if (failure.kind === 'package') setRunState(record, 'error', `Eksik paket: ${failure.name}`, `Missing package: ${failure.name}`);
      else if (failure.kind === 'file') setRunState(record, 'error', `Dosya bulunamadı: ${failure.name}`, `File not found: ${failure.name}`);
      else setRunState(record, 'error', 'PDF oluşturulamadı. Derleme günlüğüne bakın.', 'Could not create a PDF. See the compilation log.');
      return;
    }
    record.output = { bytes: result.pdf, name: basename(main).replace(/\.tex$/i, '.pdf'), revision };
    if (current === record) {
      if (phone.matches && workspace.dataset.mobileView !== 'ai') setWorkspaceView('pdf');
      await showPdf(record, false);
    }
    if (record.status[0] !== 'error') setRunState(record, 'ok', 'PDF hazır', 'PDF ready');
  } catch (error) {
    if (controller.signal.aborted) {
      const timedOut = controller.signal.reason === 'timeout';
      const tr = timedOut ? 'Derleme zaman sınırını aştı.' : 'Derleme durduruldu.';
      const en = timedOut ? 'Compilation timed out.' : 'Compilation stopped.';
      setCompileLog(record, tr, en);
      setRunState(record, timedOut ? 'error' : 'idle', tr, en);
    } else {
      setCompileLog(record, error.message || 'Bilinmeyen derleme hatası.', error.message || 'Unknown compilation error.');
      record.logOpen = true;
      if (current === record && phone.matches && workspace.dataset.mobileView !== 'ai') setWorkspaceView('source');
      setRunState(record, 'error', 'Derleyici başlatılamadı.', 'Could not start the compiler.');
    }
  } finally {
    clearTimeout(timeout);
    record.job = undefined;
    if (current === record) decorateWorkbench();
    renderTabs();
  }
}

logPanel.addEventListener('toggle', () => { if (current) current.logOpen = logPanel.open; });
compileButton.addEventListener('click', () => void runCompile());
stopButton.addEventListener('click', () => current?.job?.abort());
addEventListener('keydown', event => {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && current && !assistantPane.contains(event.target) && !byId('name-dialog').open) {
    // Handle the shortcut before CodeMirror's default blank-line command.
    event.preventDefault();
    event.stopPropagation();
    void runCompile();
  }
}, { capture: true });

byId('language').addEventListener('click', () => {
  const next = language === 'tr' ? 'en' : 'tr';
  setLanguage(next);
  if (current && !isAsset(current.project.active)) editor.dispatch({ effects: languageCompartment.reconfigure(editorLocale()) });
  renderLibrary();
  renderTabs();
  renderTree();
  writeStorage('language', next);
});
byId('theme').addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  setTheme(next);
  writeStorage('theme', next);
});
darkQuery.addEventListener('change', event => {
  if (!readStorage('theme')) setTheme(event.matches ? 'dark' : 'light');
});
addEventListener('pagehide', () => {
  for (const record of records.values()) {
    persist(record);
    record.job?.abort();
  }
});

function sourceReference(scope, path, first, last) {
  if (!current) return;
  const { active, files, id } = current.project;
  if (scope === 'selection') path = active;
  if (!Object.hasOwn(files, path) || typeof files[path] !== 'string') return;
  const doc = path === active ? editor.state.doc : current.editors.get(path)?.doc ?? Text.of(files[path].split(/\r\n?|\n/));
  let from = 0, to = doc.length;
  if (scope === 'selection') {
    ({ from, to } = editor.state.selection.main);
    if (from === to) return;
  } else if (scope === 'lines') {
    if (!Number.isInteger(first) || !Number.isInteger(last) || first < 1 || last < first || last > doc.lines) return;
    from = doc.line(first).from;
    to = doc.line(last).to;
  }
  if (!current.sourceVersions.has(path)) current.sourceVersions.set(path, Symbol());
  return {
    projectId: id, path, version: current.sourceVersions.get(path), doc, scope, from, to,
    first: scope === 'lines' ? first : doc.lineAt(from).number,
    last: scope === 'file' ? doc.lines : scope === 'lines' ? last : doc.lineAt(to - 1).number,
  };
}

function isCurrentReference(reference) {
  return current?.project.id === reference.projectId && current.sourceVersions.get(reference.path) === reference.version;
}

function gotoSource(reference) {
  const live = current?.project.id === reference.projectId && sourceReference('file', reference.path);
  if (!live) {
    throw new InputError('Kaynak dosya artık bu projede değil.', 'This source file is no longer in the project.');
  }
  const unchanged = live.version === reference.version;
  const { doc } = live;
  if (!unchanged && reference.last > doc.lines && reference.scope !== 'file') {
    throw new InputError('Bu satır aralığı artık dosyada yok.', 'This line range no longer exists in the file.');
  }
  const from = reference.scope === 'file' ? 0 : unchanged ? reference.from : doc.line(reference.first).from;
  const to = reference.scope === 'file' ? 0 : unchanged ? reference.to : doc.line(reference.last).to;
  chooseFile(current, reference.path);
  editor.dispatch({ selection: { anchor: from, head: to }, scrollIntoView: true });
  editor.focus();
}

setLanguage(readStorage('language'));
const theme = readStorage('theme');
setTheme(['light', 'dark'].includes(theme) ? theme : (darkQuery.matches ? 'dark' : 'light'));
const assistant = attachAssistant({
  getFiles() {
    if (!current) return { paths: [] };
    const { files, active, main } = current.project;
    return { paths: Object.keys(files).filter(path => !isAsset(path)), active, main };
  },
  getReference: sourceReference,
  isCurrentReference,
  gotoSource,
  save,
  applyTranslation(reference, replacements) {
    if (!isCurrentReference(reference)) throw new InputError(
      'Kaynak dosya değişti. Uygulamak için yeni bir önizleme oluşturun.',
      'The source file changed. Generate a new preview before applying.',
    );
    const changes = ChangeSet.of(replacements, reference.doc.length);
    const { project } = current;
    validateProject({ ...project, files: { ...project.files, [reference.path]: changes.apply(reference.doc).toString() } });
    chooseFile(current, reference.path);
    editor.dispatch({ changes, selection: { anchor: replacements[0].from }, scrollIntoView: true, userEvent: 'input.translate' });
    editor.focus();
  },
  insertText(value) {
    if (!current || isAsset(current.project.active)) {
      throw new InputError('Önce düzenlenebilir bir dosya açın.', 'Open an editable file first.');
    }
    const { doc, selection } = editor.state;
    if (isTex(current.project.active) && doc.length && selection.main.from === 0 && selection.main.to === doc.length) {
      throw new InputError(
        'Model yanıtı tüm LaTeX dosyasının yerini alamaz. Seçimi daraltın veya dosya çevirisi önizlemesini kullanın.',
        'A model reply cannot replace the entire LaTeX file. Narrow the selection or use the file translation preview.',
      );
    }
    if (phone.matches) setWorkspaceView('source');
    editor.dispatch(editor.state.replaceSelection(value), { scrollIntoView: true });
    editor.focus();
  },
});

async function boot() {
  byId('new-project').disabled = byId('import-project').disabled = true;
  try {
    store = await createProjectStore(deployment);
    for (const project of await store.list()) {
      try {
        putRecord(validateProject(project));
      } catch (error) {
        projectError(error);
      }
    }
    if (!records.size && !readStorage('initialized')) {
      const raw = readStorage('draft');
      const saved = raw ? JSON.parse(raw) : null;
      let project;
      if (typeof saved?.source === 'string') {
        let filename = 'main.tex';
        try {
          filename = leafName(saved.name ?? filename, true);
        } catch {
          message(libraryStatus, 'Eski dosya adı desteklenmiyor; içeriği main.tex olarak taşındı.', 'The old filename is not supported; its content was migrated as main.tex.');
        }
        project = newProject(t('Önceki taslak', 'Previous draft'), saved.source, filename);
      } else {
        project = newProject(t('İlk projem', 'My first project'), languageTemplates().article);
      }
      await store.put(project);
      putRecord(project);
    }
    writeStorage('initialized', '1');
  } catch (error) {
    console.warn('Dizgi project storage initialization failed:', error);
    message(libraryStatus, 'Yerel proje kayıtları açılamadı. Düzenlemeleri ZIP olarak yedekleyin.', 'Could not open local project storage. Back up your work as ZIP.', 'error');
  }
  try {
    const state = JSON.parse(readStorage('tabs') ?? '{}');
    if (Array.isArray(state.open)) openIds.push(...new Set(state.open.filter(id => records.has(id))));
    if (openIds.includes(state.active)) openProject(state.active);
  } catch (error) {
    console.warn('Dizgi could not restore tabs:', error);
    message(libraryStatus, 'Önceki sekmeler açılamadı; projeleriniz listede.', 'Could not restore the previous tabs; your projects are still in the list.', 'error');
  }
  renderLibrary();
  renderTabs();
  showStoragePolicy();
  byId('new-project').disabled = byId('import-project').disabled = false;
}
void boot();
