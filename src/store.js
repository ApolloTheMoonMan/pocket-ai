const open = new Promise((res, rej) => {
  const r = indexedDB.open('pocket-ai', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('chats', { keyPath: 'id' });
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
const run = async (mode, fn) => {
  const db = await open;
  return new Promise((res, rej) => {
    const tx = db.transaction('chats', mode);
    const req = fn(tx.objectStore('chats'));
    tx.oncomplete = () => res(req.result);
    tx.onerror = tx.onabort = () => rej(tx.error);
  });
};
export const chats = {
  all: async () => (await run('readonly', (s) => s.getAll())).sort((a, b) => b.updated - a.updated),
  save: (c) => run('readwrite', (s) => s.put(c)),
  remove: (id) => run('readwrite', (s) => s.delete(id)),
  clear: () => run('readwrite', (s) => s.clear()),
};

const DEFAULTS = {
  name: 'Pocket',
  instructions: '',
  about: '',
  style: 'balanced',
  temperature: 0.6,
  maxTokens: 768,
  speak: false,
  size: 'standard',
  brainReady: {},
  earsReady: false,
};
export const settings = { ...DEFAULTS, ...JSON.parse(localStorage.getItem('settings') || '{}') };
export const saveSettings = (patch) => {
  Object.assign(settings, patch);
  localStorage.setItem('settings', JSON.stringify(settings));
};
export const resetSettings = () => { localStorage.removeItem('settings'); Object.assign(settings, structuredClone(DEFAULTS)); };
