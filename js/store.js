// Private, on-device storage (IndexedDB). Nothing here is ever sent
// anywhere: the app has no server, no account and no analytics.
// Browser storage is not encrypted and can be cleared by the browser or by
// you, so use Export regularly to keep a backup.

const DB_NAME = 'internal-tides';
const DB_VERSION = 2;
let dbPromise = null;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('days')) db.createObjectStore('days', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('photos')) db.createObjectStore('photos', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv', { keyPath: 'k' });
      if (!db.objectStoreNames.contains('audio')) db.createObjectStore('audio', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx(store, mode, fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    Promise.resolve(fn(s)).then((r) => { out = r; });
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

const reqP = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

let persistAsked = false;
async function askPersist() {
  if (persistAsked) return;
  persistAsked = true;
  try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch { /* ignore */ }
}

// ---------- day records ----------
export async function getDay(key) {
  return (await tx('days', 'readonly', (s) => reqP(s.get(key)))) || { key };
}

export async function putDay(rec) {
  askPersist();
  const clean = { ...rec, updated: new Date().toISOString() };
  return tx('days', 'readwrite', (s) => reqP(s.put(clean)));
}

export async function patchDay(key, patch) {
  const cur = await getDay(key);
  const next = { ...cur, ...patch, key };
  for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k];
  await putDay(next);
  return next;
}

export async function daysBetween(fromKey, toKey) {
  return tx('days', 'readonly', (s) => reqP(s.getAll(IDBKeyRange.bound(fromKey, toKey))));
}

export async function allDays() {
  return tx('days', 'readonly', (s) => reqP(s.getAll()));
}

// ---------- photos ----------
export async function getPhoto(key) {
  return tx('photos', 'readonly', (s) => reqP(s.get(key)));
}
export async function putPhoto(key, blob) {
  askPersist();
  return tx('photos', 'readwrite', (s) => reqP(s.put({ key, blob, type: blob.type, added: new Date().toISOString() })));
}
export async function deletePhoto(key) {
  return tx('photos', 'readwrite', (s) => reqP(s.delete(key)));
}
export async function photoKeys() {
  return tx('photos', 'readonly', (s) => reqP(s.getAllKeys()));
}

/** Shrink a photo before storing it, to keep storage small. */
export async function resizeImage(file, max = 1600, quality = 0.85) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = url;
    });
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d').drawImage(img, 0, 0, w, h);
    return await new Promise((res) => c.toBlob((b) => res(b || file), 'image/jpeg', quality));
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ---------- key/value (settings, intentions, local year files) ----------
export async function kvGet(k, fallback = null) {
  const r = await tx('kv', 'readonly', (s) => reqP(s.get(k)));
  return r ? r.v : fallback;
}
export async function kvSet(k, v) {
  askPersist();
  return tx('kv', 'readwrite', (s) => reqP(s.put({ k, v })));
}
export async function kvDelete(k) {
  return tx('kv', 'readwrite', (s) => reqP(s.delete(k)));
}
export async function kvPrefix(prefix) {
  return tx('kv', 'readonly', (s) => reqP(s.getAll(IDBKeyRange.bound(prefix, prefix + '\uffff'))));
}

// ---------- personal soundscapes (audio files picked from this device) ----------
// Kept out of backups: they can be large, and you still have the original file.
export async function audioList() {
  const all = await tx('audio', 'readonly', (s) => reqP(s.getAll()));
  return all.map(({ id, name, type, added }) => ({ id, name, type, added }));
}
export async function audioGet(id) {
  return tx('audio', 'readonly', (s) => reqP(s.get(id)));
}
export async function audioPut(rec) {
  askPersist();
  return tx('audio', 'readwrite', (s) => reqP(s.put(rec)));
}
export async function audioDelete(id) {
  return tx('audio', 'readwrite', (s) => reqP(s.delete(id)));
}

// ---------- backup ----------
const blobToDataURL = (blob) => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(r.result);
  r.onerror = rej;
  r.readAsDataURL(blob);
});
const dataURLToBlob = async (url) => (await fetch(url)).blob();

export async function exportAll({ photos = true } = {}) {
  const days = await allDays();
  const kv = await tx('kv', 'readonly', (s) => reqP(s.getAll()));
  const out = { app: 'internal-tides', version: 1, exported: new Date().toISOString(), days, kv, photos: [] };
  if (photos) {
    const ph = await tx('photos', 'readonly', (s) => reqP(s.getAll()));
    for (const p of ph) out.photos.push({ key: p.key, added: p.added, data: await blobToDataURL(p.blob) });
  }
  return out;
}

export async function importAll(data) {
  if (!data || data.app !== 'internal-tides') throw new Error('This does not look like an Internal Tides backup.');
  let n = 0;
  for (const d of data.days || []) { await tx('days', 'readwrite', (s) => reqP(s.put(d))); n++; }
  for (const r of data.kv || []) { await tx('kv', 'readwrite', (s) => reqP(s.put(r))); n++; }
  for (const p of data.photos || []) {
    const blob = await dataURLToBlob(p.data);
    await tx('photos', 'readwrite', (s) => reqP(s.put({ key: p.key, blob, type: blob.type, added: p.added })));
    n++;
  }
  return n;
}

export async function wipeAll() {
  for (const s of ['days', 'photos', 'kv', 'audio']) await tx(s, 'readwrite', (st) => reqP(st.clear()));
}

export async function storageEstimate() {
  try { return await navigator.storage.estimate(); } catch { return null; }
}
