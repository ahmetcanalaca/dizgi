function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.addEventListener('success', () => resolve(request.result), { once: true });
    request.addEventListener('error', () => reject(request.error), { once: true });
  });
}

export async function connectProjects(scope) {
  if (typeof scope !== 'string' || !scope.startsWith('dizgi:v2:')) throw new TypeError('Invalid project storage scope');
  const request = indexedDB.open(`${scope}projects`, 1);
  request.addEventListener('upgradeneeded', () => request.result.createObjectStore('projects', { keyPath: 'id' }));
  const db = await requestResult(request);
  db.addEventListener('versionchange', () => db.close());
  function write(run) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction('projects', 'readwrite');
      tx.addEventListener('complete', resolve, { once: true });
      tx.addEventListener('abort', () => reject(tx.error), { once: true });
      run(tx.objectStore('projects'));
    });
  }
  return {
    persistent: true,
    list: () => requestResult(db.transaction('projects').objectStore('projects').getAll()),
    put: project => write(store => store.put(project)),
    remove: id => write(store => store.delete(id)),
  };
}

export function connectMemoryProjects() {
  const projects = new Map();
  const clone = value => structuredClone(value);
  return {
    persistent: false,
    list: async () => [...projects.values()].map(clone),
    put: async project => { projects.set(project.id, clone(project)); },
    remove: async id => { projects.delete(id); },
  };
}

export async function createProjectStore(policy, connect = connectProjects) {
  if (policy?.allowed !== true || policy?.persistent !== true) return connectMemoryProjects();
  const store = await connect(policy.storageScope);
  return { ...store, persistent: true };
}
