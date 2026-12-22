// IndexedDB storage. Data lives apart from the cached app files, so app updates never touch it.
const DB = 'v60';
const VERSION = 1; // raise together with a new block in upgrade(); never edit an old block
const STORES = ['coffees', 'brews', 'kv'];

let dbp = null;

function upgrade(db, from) {
  if (from < 1) {
    db.createObjectStore('coffees', { keyPath: 'id' });
    db.createObjectStore('brews', { keyPath: 'id' });
    db.createObjectStore('kv');
  }
}

function open() {
  dbp ??= new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, VERSION);
    r.onupgradeneeded = (e) => upgrade(r.result, e.oldVersion);
    r.onerror = () => { dbp = null; reject(r.error); };
    r.onblocked = () => { dbp = null; reject(new Error('blocked')); };
    r.onsuccess = () => {
      const db = r.result;
      // iOS can close the connection in the background; reopen on the next call.
      db.onclose = () => { dbp = null; };
      db.onversionchange = () => { db.close(); dbp = null; };
      resolve(db);
    };
  });
  return dbp;
}

async function run(mode, fn, retry = true) {
  const db = await open();
  let t;
  try { t = db.transaction(STORES, mode); } catch (e) {
    dbp = null;
    if (retry) return run(mode, fn, false);
    throw e;
  }
  try {
    return await new Promise((resolve, reject) => {
      const out = fn(t);
      t.oncomplete = () => resolve(out && 'result' in out ? out.result : out);
      t.onabort = () => reject(t.error || new Error('aborted')); // fires after every failure
    });
  } catch (e) {
    // iOS sometimes loses the database process. Nothing was written, so try once on a fresh connection.
    if (retry && ['UnknownError', 'InvalidStateError', 'AbortError', 'Error'].includes(e.name)) {
      try { db.close(); } catch { /* already closed */ }
      dbp = null;
      return run(mode, fn, false);
    }
    throw e;
  }
}

export const all = (store) => run('readonly', (t) => t.objectStore(store).getAll());
export const get = (key) => run('readonly', (t) => t.objectStore('kv').get(key));
export const set = (key, value) => run('readwrite', (t) => { t.objectStore('kv').put(value, key); });
export const del = (key) => run('readwrite', (t) => { t.objectStore('kv').delete(key); });

/** Writes several records in one transaction: all of them are saved, or none. */
export const save = ({ coffees = [], brews = [], kv = {} }) => run('readwrite', (t) => {
  coffees.forEach((c) => t.objectStore('coffees').put(c));
  brews.forEach((b) => t.objectStore('brews').put(b));
  for (const [k, v] of Object.entries(kv)) v === null ? t.objectStore('kv').delete(k) : t.objectStore('kv').put(v, k);
});
export const removeBrew = (id, coffee) => run('readwrite', (t) => {
  t.objectStore('brews').delete(id);
  t.objectStore('coffees').put(coffee);
});
export const removeCoffee = (id, brewIds) => run('readwrite', (t) => {
  t.objectStore('coffees').delete(id);
  brewIds.forEach((b) => t.objectStore('brews').delete(b));
});

/** Replaces everything, in one transaction. */
export const replaceAll = ({ coffees, brews, settings }) => run('readwrite', (t) => {
  for (const s of STORES) t.objectStore(s).clear();
  coffees.forEach((c) => t.objectStore('coffees').put(c));
  brews.forEach((b) => t.objectStore('brews').put(b));
  t.objectStore('kv').put(settings, 'settings');
});
