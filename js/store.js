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
    req.onsuccess = () => {
      req.result.onclose = () => (dbPromise = undefined); // iOS가 연결을 끊으면 다시 연다.
      resolve(req.result);
    };
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function run(mode, fn) {
  try {
    const d = await db();
    return await new Promise((resolve, reject) => {
      const tx = d.transaction('voice', mode);
      const req = fn(tx.objectStore('voice'));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = tx.onabort = () => reject(tx.error || req.error);
    });
  } catch (e) {
    dbPromise = undefined; // 다음 시도에서 새로 연결한다.
    throw e;
  }
}

// iOS Safari는 Blob을 그대로 저장하다 실패할 때가 있어 바이트와 형식으로 나눠 넣는다.
const unpack = (v) => (v?.buffer ? new Blob([v.buffer], { type: v.type }) : v);

export const voices = {
  get: (k) => run('readonly', (s) => s.get(k)).then(unpack).catch(() => undefined),
  put: async (k, blob) => {
    const value = { type: blob.type, buffer: await blob.arrayBuffer() };
    return run('readwrite', (s) => s.put(value, k));
  },
  del: (k) => run('readwrite', (s) => s.delete(k)),
  keys: () => run('readonly', (s) => s.getAllKeys()).catch(() => []),
};
