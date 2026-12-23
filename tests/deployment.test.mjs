import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { loadDeployment, resolveDeployment, validateDeploymentConfig } from '../src/deployment.mjs';
import { createPreferenceStore } from '../src/preference-store.mjs';
import { createProjectStore } from '../src/project-store.mjs';

const config = JSON.parse(await readFile(new URL('../site/deployment.json', import.meta.url), 'utf8'));

test('deployment guard accepts only configured origins and paths', () => {
  const pages = resolveDeployment('https://ahmetcanalaca.github.io/dizgi/', config);
  assert.equal(pages.allowed, true);
  assert.equal(pages.mode, 'memory');
  assert.equal(pages.persistent, false);

  const desktop = resolveDeployment('https://dizgi.example/index.html', config);
  assert.equal(desktop.allowed, true);
  assert.equal(desktop.mode, 'persistent');
  assert.match(desktop.storageScope, /^dizgi:v2:/);

  const preview = resolveDeployment('http://127.0.0.1:49152/dizgi/', config);
  assert.equal(preview.id, 'loopback-preview');
  assert.equal(preview.persistent, true);

  for (const address of [
    'https://other.example/dizgi/',
    'https://ahmetcanalaca.github.io/other/',
    'https://ahmetcanalaca.github.io/dizgi/sibling/',
    'http://127.0.0.1:49152/',
    'file:///dizgi/index.html',
  ]) assert.equal(resolveDeployment(address, config).allowed, false, address);
});

test('deployment guard fails closed for missing or invalid configuration', async () => {
  assert.equal((await loadDeployment('https://example.test/dizgi/', async () => ({ ok: false }))).mode, 'blocked');
  assert.equal((await loadDeployment('https://example.test/dizgi/', async () => { throw new Error('unavailable'); })).mode, 'blocked');
  assert.throws(() => validateDeploymentConfig({
    version: 1,
    deployments: [{ id: 'unsafe', origin: 'https://example.test', path: '/', storage: 'persistent' }],
  }));
  assert.equal(resolveDeployment('https://ahmetcanalaca.github.io/dizgi/', { version: 2 }).allowed, false);
});

test('blocked and shared-origin storage does not touch browser persistence', async () => {
  let storageAccesses = 0;
  let projectConnections = 0;
  const inaccessibleStorage = () => {
    storageAccesses++;
    throw new Error('browser storage must not be accessed');
  };
  for (const policy of [
    resolveDeployment('https://other.example/dizgi/', config),
    resolveDeployment('https://ahmetcanalaca.github.io/dizgi/', config),
  ]) {
    const preferences = createPreferenceStore(policy, inaccessibleStorage);
    assert.equal(preferences.get('theme'), null);
    preferences.set('theme', 'dark');
    const projects = await createProjectStore(policy, async () => {
      projectConnections++;
      throw new Error('IndexedDB must not be opened');
    });
    const project = { id: 'memory-only', files: { 'main.tex': 'text' } };
    await projects.put(project);
    assert.equal(projects.persistent, false);
    assert.equal((await projects.list())[0].id, project.id);
    project.files['main.tex'] = 'mutated';
    assert.equal((await projects.list())[0].files['main.tex'], 'text');
    await projects.remove(project.id);
    assert.deepEqual(await projects.list(), []);
  }
  assert.equal(storageAccesses, 0);
  assert.equal(projectConnections, 0);
});

test('dedicated-origin preferences use the deployment-scoped key', async () => {
  const policy = resolveDeployment('https://dizgi.example/', config);
  const values = new Map();
  const preferences = createPreferenceStore(policy, () => ({
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  }));
  preferences.set('theme', 'dark');
  assert.equal(preferences.get('theme'), 'dark');
  assert.deepEqual([...values.keys()], [`${policy.storageScope}preferences:theme`]);
  assert.throws(() => preferences.get('project-data'));

  const expected = { persistent: true, list: async () => [] };
  let scope;
  const projects = await createProjectStore(policy, async value => {
    scope = value;
    return expected;
  });
  assert.equal(scope, policy.storageScope);
  assert.equal(projects.persistent, true);
  assert.equal(typeof projects.list, 'function');
});
