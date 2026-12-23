import assert from 'node:assert/strict';
import { test } from 'node:test';
import { zipSync } from 'fflate';
import { addFile, addFolder, exportProject, importProject, newProject, removeItem, renameItem, validateProject } from '../src/project.mjs';

test('a project can back up nested files and a different main document without sharing identity', () => {
  const project = newProject('Rapor', String.raw`\input{bolumler/giris}`);
  addFolder(project, 'bolumler');
  addFile(project, 'bolumler/giris.tex', 'Giriş');
  addFile(project, 'versiyon.tex', 'İkinci giriş noktası');
  addFile(project, 'kaynaklar.bib', '@article{example,title={Example}}');
  project.main = 'versiyon.tex';
  const restored = importProject(exportProject(project), 'İçe aktarılan proje');
  assert.notEqual(restored.id, project.id);
  assert.equal(restored.title, project.title);
  assert.equal(restored.main, 'versiyon.tex');
  assert.deepEqual(restored.folders, ['bolumler']);
  assert.equal(restored.files['bolumler/giris.tex'], 'Giriş');
  assert.equal(restored.files['kaynaklar.bib'], project.files['kaynaklar.bib']);
});

test('moving a subtree preserves the active and main files and protects the entry point from deletion', () => {
  const project = newProject('Dosyalar', 'Örnek');
  addFolder(project, 'parcalar');
  addFolder(project, 'parcalar/alt');
  addFile(project, 'parcalar/alt/rapor.tex', 'Rapor');
  project.active = project.main = 'parcalar/alt/rapor.tex';
  renameItem(project, 'parcalar', 'sections');
  assert.equal(project.main, 'sections/alt/rapor.tex');
  assert.equal(project.active, project.main);
  assert.equal(project.files[project.main], 'Rapor');
  assert.throws(() => removeItem(project, 'sections'));
  project.main = 'main.tex';
  assert.deepEqual(removeItem(project, 'sections'), ['sections/alt/rapor.tex']);
  assert.equal(project.active, 'main.tex');
  assert.doesNotThrow(() => validateProject(project));
});

test('rejects tree collisions and ZIP entries that escape the virtual project', () => {
  const project = newProject('Çalışma', 'Örnek');
  assert.throws(() => addFile(project, 'MAIN.tex', 'Different contents'));
  assert.throws(() => addFolder(project, 'missing/parent'));
  assert.throws(() => addFile(project, '../other.tex', 'Outside'));
  const archive = zipSync({ '../invalid.tex': new TextEncoder().encode('Outside') });
  assert.throws(() => importProject(archive, 'Invalid archive'));
});
