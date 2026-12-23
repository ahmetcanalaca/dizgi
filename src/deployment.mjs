const blocked = reason => ({
  allowed: false,
  id: 'blocked',
  mode: 'blocked',
  persistent: false,
  reason,
  storageScope: '',
});

function validPath(value) {
  return typeof value === 'string' && value.startsWith('/') && value.endsWith('/') &&
    !value.includes('\\') && !value.split('/').includes('..');
}

function validOrigin(value) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash || url.origin !== value) {
    throw new TypeError('Invalid deployment origin');
  }
  return url.origin;
}

function parseDeployment(entry) {
  if (!entry || typeof entry !== 'object' || !/^[a-z0-9][a-z0-9-]*$/.test(entry.id) ||
      !validPath(entry.path) || !['none', 'persistent'].includes(entry.storage)) {
    throw new TypeError('Invalid deployment entry');
  }
  if (entry.storage === 'persistent' && entry.dedicatedOrigin !== true) {
    throw new TypeError('Persistent storage requires a dedicated origin');
  }
  const hasOrigin = typeof entry.origin === 'string';
  if (hasOrigin === Boolean(entry.loopback)) throw new TypeError('Deployment must specify one origin type');
  return {
    id: entry.id,
    origin: hasOrigin ? validOrigin(entry.origin) : undefined,
    loopback: Boolean(entry.loopback),
    path: entry.path,
    storage: entry.storage,
  };
}

export function validateDeploymentConfig(value) {
  if (!value || value.version !== 1 || !Array.isArray(value.deployments) || !value.deployments.length) {
    throw new TypeError('Invalid deployment configuration');
  }
  const deployments = value.deployments.map(parseDeployment);
  if (new Set(deployments.map(entry => entry.id)).size !== deployments.length) {
    throw new TypeError('Duplicate deployment id');
  }
  return { version: 1, deployments };
}

function isLoopback(url) {
  return url.protocol === 'http:' && ['127.0.0.1', '::1', 'localhost'].includes(url.hostname);
}

export function resolveDeployment(pageUrl, config) {
  let url;
  try {
    url = new URL(pageUrl);
  } catch {
    return blocked('invalid-page-url');
  }
  let validated;
  try {
    validated = validateDeploymentConfig(config);
  } catch {
    return blocked('invalid-config');
  }
  const match = validated.deployments.find(entry =>
    (entry.origin ? url.origin === entry.origin : entry.loopback && isLoopback(url)) &&
    (url.pathname === entry.path || url.pathname === `${entry.path}index.html`));
  if (!match) return blocked('origin-or-path-not-allowed');
  const persistent = match.storage === 'persistent';
  return {
    allowed: true,
    id: match.id,
    mode: persistent ? 'persistent' : 'memory',
    persistent,
    reason: persistent ? 'dedicated-origin' : 'shared-origin',
    storageScope: `dizgi:v2:${encodeURIComponent(url.origin)}:${match.id}:`,
  };
}

export async function loadDeployment(pageUrl, fetcher = fetch) {
  let configUrl;
  try {
    configUrl = new URL('deployment.json', pageUrl);
  } catch {
    return blocked('invalid-page-url');
  }
  try {
    const response = await fetcher(configUrl, {
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return blocked('config-unavailable');
    return resolveDeployment(pageUrl, await response.json());
  } catch {
    return blocked('config-unavailable');
  }
}
