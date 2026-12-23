import { InputError, language, t, text } from './i18n.mjs';
import { basename, isTex, parent } from './project.mjs';

const byId = id => document.getElementById(id);

function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.classList.add('icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(svg.namespaceURI, 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
}

function button(name, handler, className = 'button icon-button', glyph) {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = className;
  element.setAttribute('aria-label', name);
  element.title = name;
  if (glyph) element.append(icon(glyph));
  element.addEventListener('click', handler);
  return element;
}

function label(value, className) {
  const element = document.createElement('span');
  element.className = className;
  element.textContent = value;
  return element;
}

export function renderProjectList(records, actions) {
  const list = byId('project-list');
  list.replaceChildren();
  for (const { project } of records) {
    const card = document.createElement('article');
    card.className = 'project-card';
    const heading = document.createElement('h3');
    const title = button(project.title, () => actions.open(project.id), 'button project-card-title', 'folder');
    title.append(label(project.title, 'project-card-name'));
    heading.append(title);
    const meta = document.createElement('p');
    const count = Object.keys(project.files).length;
    const date = new Intl.DateTimeFormat(language, { dateStyle: 'medium' }).format(project.updated);
    meta.textContent = `${t(`${count} dosya`, `${count} ${count === 1 ? 'file' : 'files'}`)} · ${date}`;
    const tools = document.createElement('div');
    tools.className = 'file-tools';
    tools.append(
      button(t('Proje adını değiştir', 'Rename project'), () => actions.rename(project.id), undefined, 'edit'),
      button(t('Projeyi ZIP indir', 'Download project ZIP'), () => actions.download(project.id), undefined, 'download'),
      button(t('Projeyi sil', 'Delete project'), () => actions.remove(project.id), undefined, 'trash'),
    );
    card.append(heading, meta, tools);
    list.append(card);
  }
}

export function renderProjectTabs(records, active, actions) {
  const tabs = byId('project-tabs');
  tabs.hidden = records.length === 0;
  tabs.replaceChildren();
  for (const record of records) {
    const { project } = record;
    const tab = document.createElement('div');
    tab.className = 'project-tab';
    tab.dataset.state = record.job ? 'busy' : 'idle';
    tab.dataset.active = String(project.id === active);
    const title = button(project.title, () => actions.open(project.id), 'button project-tab-title');
    title.append(label(project.title, 'project-tab-name'));
    if (project.id === active) title.setAttribute('aria-current', 'page');
    tab.append(title, button(
      t(`${project.title} sekmesini kapat`, `Close ${project.title} tab`), () => actions.close(project.id),
      undefined, 'close',
    ));
    tabs.append(tab);
  }
}

export function renderFiles(record, actions) {
  const container = byId('file-tree');
  const { project, selected, expanded } = record;
  const tree = new Map();
  function add(path, folder) {
    const directory = parent(path);
    if (!tree.has(directory)) tree.set(directory, []);
    tree.get(directory).push({ path, folder });
  }
  for (const path of project.folders) add(path, true);
  for (const path of Object.keys(project.files)) add(path, false);
  function makeRow(path, depth, folder) {
    const root = !path;
    const title = root ? t('Proje kökü', 'Project root') : basename(path);
    const open = root || expanded.has(path);
    const row = button(title, () => actions.select(path, folder), 'button tree-button', folder ? 'folder' : 'file');
    row.title = path || title;
    row.style.setProperty('--depth', String(depth));
    if (path === selected) row.setAttribute('aria-current', 'true');
    if (folder && !root) row.setAttribute('aria-expanded', String(open));
    row.append(label(title, 'tree-name'));
    if (path === project.main) row.append(label(t('Ana', 'Main'), 'tree-main'));
    return row;
  }
  const rows = [makeRow('', 0, true)];
  function show(directory, depth) {
    const children = [...(tree.get(directory) ?? [])].sort((a, b) => Number(b.folder) - Number(a.folder) || a.path.localeCompare(b.path, language));
    for (const { path, folder } of children) {
      rows.push(makeRow(path, depth, folder));
      if (folder && expanded.has(path)) show(path, depth + 1);
    }
  }
  const focused = container.contains(document.activeElement) ? document.activeElement.title : null;
  show('', 1);
  container.replaceChildren(...rows);
  if (focused) rows.find(row => row.title === focused)?.focus({ preventScroll: true });
  const selectedFile = Object.hasOwn(project.files, selected);
  byId('item-path').textContent = selected || '/';
  byId('item-path').title = selected || '/';
  byId('make-main').disabled = !selectedFile || !isTex(selected) || selected === project.main;
  byId('rename-file').disabled = !selected;
  byId('delete-file').disabled = !selected || selected === project.main || project.main.startsWith(`${selected}/`);
}

export function namePrompt() {
  const dialog = byId('name-dialog');
  const form = byId('name-form');
  const field = byId('name-input');
  const feedback = byId('name-error');
  const submit = byId('name-submit');
  let action;
  byId('name-cancel').addEventListener('click', () => dialog.close());
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!action || submit.disabled) return;
    try {
      action(field.value);
      dialog.close();
    } catch (error) {
      feedback.hidden = false;
      text(feedback, error.message, error.english);
    }
  });
  return (config, onSubmit) => {
    action = value => {
      if (!value.trim()) throw new InputError('Bir ad girin.', 'Enter a name.');
      onSubmit(value);
    };
    field.value = config.initial ?? '';
    text(byId('name-title'), ...config.title);
    text(byId('name-label'), ...config.label);
    text(byId('name-context'), ...(config.context ?? ['', '']));
    text(submit, ...(config.submit ?? ['Oluştur', 'Create']));
    feedback.hidden = true;
    dialog.showModal();
    field.select();
  };
}
