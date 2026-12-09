/**
 * 升级前自动备份：插件升级后，每个聊天第一次打开时，先把旧的手机存档在浏览器里留一份（每个聊天只留最近一份）。
 * 升级出了岔子可以在 设置 → 数据与存储 里一键恢复。存在 IndexedDB，不跟着聊天走。
 */
const DB = 'stphone-prev';
const STORE = 'archives';

interface Rec {
  key: string;
  from: string;
  to: string;
  at: number;
  data: unknown;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'key' });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export async function getPrev(key: string): Promise<Rec | undefined> {
  try {
    const db = await open();
    return await new Promise(resolve => {
      const q = db.transaction(STORE).objectStore(STORE).get(key);
      q.onsuccess = () => resolve(q.result as Rec | undefined);
      q.onerror = () => resolve(undefined);
    });
  } catch {
    return undefined;
  }
}

/** 升级后第一次打开这个聊天：留一份旧存档（同一次升级只留一次） */
export async function savePrev(key: string, data: unknown, from: string, to: string): Promise<void> {
  if (!data) return;
  try {
    const old = await getPrev(key);
    if (old && old.to === to) return;
    const db = await open();
    await new Promise<void>(resolve => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put({ key, from, to, at: Date.now(), data: JSON.parse(JSON.stringify(data)) } satisfies Rec);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    /* 存不了就算了，不影响使用 */
  }
}
