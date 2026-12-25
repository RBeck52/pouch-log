// IndexedDB storage. Everything stays on this device.
const NAME = 'pouch-log';
let opening;

const open = () => opening ??= new Promise((resolve, reject) => {
  const r = indexedDB.open(NAME, 1);
  r.onupgradeneeded = () => {
    r.result.createObjectStore('entries', { keyPath: 'id' });
    r.result.createObjectStore('kv');
  };
  r.onsuccess = () => {
    r.result.onclose = () => { opening = null; };
    r.result.onversionchange = () => { r.result.close(); opening = null; };
    resolve(r.result);
  };
  r.onerror = () => { opening = null; reject(r.error); };
});

// Resolves only once the transaction has committed. iOS can drop the connection
// while the app is in the background, so a failure is retried once on a new one.
async function tx(stores, mode, work, retry = true) {
  try {
    const db = await open();
    return await new Promise((resolve, reject) => {
      const t = db.transaction(stores, mode, mode === 'readwrite' ? { durability: 'strict' } : undefined);
      const req = work(t);
      t.oncomplete = () => resolve(req?.result);
      t.onabort = t.onerror = () => reject(t.error ?? new Error('Storage failed'));
    });
  } catch (err) {
    if (!retry || err?.name === 'QuotaExceededError') throw err;
    opening = null;
    return tx(stores, mode, work, false);
  }
}

export const allEntries = () => tx(['entries'], 'readonly', t => t.objectStore('entries').getAll());
export const putEntries = list => tx(['entries'], 'readwrite', t => { for (const e of list) t.objectStore('entries').put(e); });
export const deleteEntry = id => tx(['entries'], 'readwrite', t => { t.objectStore('entries').delete(id); });
export const getKv = key => tx(['kv'], 'readonly', t => t.objectStore('kv').get(key));
export const setKv = (key, value) => tx(['kv'], 'readwrite', t => { t.objectStore('kv').put(value, key); });
