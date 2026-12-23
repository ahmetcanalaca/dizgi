const allowedNames = new Set(['draft', 'files', 'initialized', 'language', 'tabs', 'theme']);

function nameKey(policy, name) {
  if (!allowedNames.has(name)) throw new TypeError('Unknown preference name');
  return `${policy.storageScope}preferences:${name}`;
}

export function createPreferenceStore(policy, getStorage = () => globalThis.localStorage) {
  const persistent = policy?.allowed === true && policy?.persistent === true;
  return {
    persistent,
    get(name) {
      if (!persistent) return null;
      return getStorage().getItem(nameKey(policy, name));
    },
    set(name, value) {
      if (!persistent) return;
      getStorage().setItem(nameKey(policy, name), value);
    },
  };
}
