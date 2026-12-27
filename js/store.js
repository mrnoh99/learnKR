// 진도와 설정은 localStorage, 부모 녹음은 IndexedDB. 모두 기기 안에만 저장한다.
const KEY = 'learnkr.v1';
const fresh = () => ({ done: {}, unlockAll: false, useMic: true, rate: 0.8, calibration: {} });

export const state = (() => {
  try { return { ...fresh(), ...JSON.parse(localStorage.getItem(KEY)) }; }
  catch { return fresh(); }
})();

export function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* 저장 불가(사생활 모드 등) */ }
}

export function resetProgress() {
  state.done = {};
  save();
}

let dbPromise;
function db() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('learnkr', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('voice');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function run(mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const req = fn(d.transaction('voice', mode).objectStore('voice'));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export const voices = {
  get: (k) => run('readonly', (s) => s.get(k)).catch(() => undefined),
  put: (k, blob) => run('readwrite', (s) => s.put(blob, k)),
  del: (k) => run('readwrite', (s) => s.delete(k)),
  keys: () => run('readonly', (s) => s.getAllKeys()).catch(() => []),
};
