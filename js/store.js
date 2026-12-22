// IndexedDB storage. Data lives apart from the cached app files, so app updates never touch it.
const DB = 'v60';
const VERSION = 1; // raise together with a new block in upgrade(); never edit an old block
const STORES = ['coffees', 'brews', 'kv'];

let dbp = null;
// Tells other open windows of the app that something was written.
const channel = 'BroadcastChannel' in globalThis ? new BroadcastChannel('v60') : null;
export const onOtherWindow = (fn) => channel?.addEventListener('message', fn);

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
    const result = await new Promise((resolve, reject) => {
      let out;
      t.oncomplete = () => resolve(out && 'result' in out ? out.result : out);
      t.onabort = () => reject(t.error || new Error('aborted')); // fires after every failure
      // An error half-way must undo what was already asked for: all or nothing.
      try { out = fn(t); } catch (e) { reject(e); t.abort(); }
    });
    if (mode === 'readwrite') channel?.postMessage('changed');
    return result;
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

/** Everything the app keeps in memory, read in one transaction. */
export const loadAll = () => run('readonly', (t) => {
  const result = {}, kv = t.objectStore('kv');
  const read = (name, req) => { req.onsuccess = () => { result[name] = req.result; }; };
  read('coffees', t.objectStore('coffees').getAll());
  read('brews', t.objectStore('brews').getAll());
  for (const k of ['settings', 'active', 'drafts', 'taste']) read(k, kv.get(k));
  return { result };
});

/** Reads a value and writes the new one in the same transaction, so newer data from another window is kept. */
function modify(store, key, change) {
  const r = store.get(key);
  r.onsuccess = () => {
    const v = change(r.result);
    if (v === undefined) return;
    if (store.keyPath) store.put(v); else store.put(v, key);
  };
}

/**
 * Writes several things in one transaction: all of them are saved, or none.
 *   coffees, brews  [{ id, patch, isNew }]  only the fields that changed. A record deleted meanwhile is not brought back.
 *   settings        changed settings
 *   drafts          { key: unfinished rating, or null to remove it }
 *   kv              { key: value, or null to remove it }
 * Resolves to the coffees and brews as they are now stored.
 */
export const save = ({ coffees = [], brews = [], settings = null, drafts = null, kv = {} }) => run('readwrite', (t) => {
  const result = { coffees: [], brews: [] };
  for (const [name, list] of Object.entries({ coffees, brews })) {
    for (const { id, patch, isNew } of list) modify(t.objectStore(name), id, (now) => {
      if (!now && !isNew) return undefined;
      const item = { ...now, ...patch };
      result[name].push(item);
      return item;
    });
  }
  const s = t.objectStore('kv');
  if (settings) modify(s, 'settings', (now) => ({ ...now, ...settings }));
  if (drafts) modify(s, 'drafts', (now) => Object.fromEntries(Object.entries({ ...now, ...drafts }).filter(([, d]) => d)));
  for (const [k, v] of Object.entries(kv)) v === null ? s.delete(k) : s.put(v, k);
  return { result };
});

const dropDrafts = (t, id) => modify(t.objectStore('kv'), 'drafts', (now) => now && Object.fromEntries(Object.entries(now).filter(([k]) => !k.endsWith(`|${id}`))));

/** Deletes a brew. If "my recipe" came from it, `unlock` clears it on the coffee. */
export const removeBrew = (id, coffeeId, unlock) => run('readwrite', (t) => {
  t.objectStore('brews').delete(id);
  dropDrafts(t, id);
  modify(t.objectStore('coffees'), coffeeId, (c) => { const next = c && unlock(c); return next === c ? undefined : next; });
});
/** Deletes a coffee with all its brews, also those added in another window. */
export const removeCoffee = (id) => run('readwrite', (t) => {
  t.objectStore('coffees').delete(id);
  const brews = t.objectStore('brews'), r = brews.getAll();
  r.onsuccess = () => r.result.forEach((b) => { if (b.coffeeId === id) { brews.delete(b.id); dropDrafts(t, b.id); } });
});

/** Replaces everything, in one transaction. */
export const replaceAll = ({ coffees, brews, settings }) => run('readwrite', (t) => {
  for (const s of STORES) t.objectStore(s).clear();
  coffees.forEach((c) => t.objectStore('coffees').put(c));
  brews.forEach((b) => t.objectStore('brews').put(b));
  t.objectStore('kv').put(settings, 'settings');
});
