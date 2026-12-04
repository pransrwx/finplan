// Small promise wrapper over IndexedDB with reopen-and-retry-once.
import { DATA_STORES } from './validate.js';

export const DB_NAME = 'finplan';
export const DB_VERSION = 1;
export const ALL_STORES = [...DATA_STORES, 'backups', 'settings'];

const RETRYABLE = new Set(['InvalidStateError', 'TransactionInactiveError', 'AbortError', 'UnknownError', 'QuotaExceededError', 'NotFoundError']);

export class DBError extends Error {
  constructor(message, cause) {
    super(message);
    this.name = 'DBError';
    this.cause = cause;
  }
}

function upgrade(db, oldVersion) {
  if (oldVersion < 1) {
    for (const s of DATA_STORES) {
      const os = db.createObjectStore(s, { keyPath: 'id' });
      if (s !== 'profiles') os.createIndex('profileId', 'profileId', { unique: false });
    }
    db.createObjectStore('backups', { keyPath: 'id' });
    db.createObjectStore('settings', { keyPath: 'key' });
  }
}

export class DB {
  constructor(name = DB_NAME) {
    this.name = name;
    this.db = null;
    this.opening = null;
  }

  open() {
    if (this.db) return Promise.resolve(this.db);
    if (this.opening) return this.opening;
    this.opening = new Promise((resolve, reject) => {
      let req;
      try {
        req = indexedDB.open(this.name, DB_VERSION);
      } catch (e) {
        this.opening = null;
        reject(new DBError('Storage is not available', e));
        return;
      }
      req.onupgradeneeded = (ev) => upgrade(req.result, ev.oldVersion);
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          this.db = null;
        };
        db.onclose = () => {
          this.db = null;
        };
        this.db = db;
        this.opening = null;
        resolve(db);
      };
      req.onerror = () => {
        this.opening = null;
        reject(new DBError('Could not open storage', req.error));
      };
      req.onblocked = () => {
        // another tab holds an old version; wait
      };
    });
    return this.opening;
  }

  close() {
    if (this.db) {
      try {
        this.db.close();
      } catch {
        /* ignore */
      }
    }
    this.db = null;
  }

  // Run a synchronous body inside one transaction; resolve with body's return value after commit.
  async tx(stores, mode, body) {
    const attempt = async () => {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        let t;
        try {
          t = db.transaction(stores, mode);
        } catch (e) {
          reject(e);
          return;
        }
        let result;
        let failed = null;
        t.oncomplete = () => resolve(result);
        t.onerror = (ev) => {
          ev.preventDefault?.();
          failed = failed || t.error;
        };
        t.onabort = () => reject(failed || t.error || new DOMException('Transaction aborted', 'AbortError'));
        try {
          result = body(t);
        } catch (e) {
          failed = e;
          try {
            t.abort();
          } catch {
            /* already finished */
          }
        }
      });
    };
    try {
      return await attempt();
    } catch (e) {
      const name = e && e.name;
      if (RETRYABLE.has(name) || /closing|closed/i.test(String(e && e.message))) {
        this.close();
        try {
          return await attempt();
        } catch (e2) {
          throw new DBError(e2 && e2.name === 'QuotaExceededError' ? 'Storage is full' : 'Could not save. Please try again.', e2);
        }
      }
      throw e;
    }
  }

  get(store, key) {
    return this.tx([store], 'readonly', (t) => holder(t.objectStore(store).get(key))).then((h) => h.v);
  }

  getAll(store) {
    return this.tx([store], 'readonly', (t) => holder(t.objectStore(store).getAll())).then((h) => h.v || []);
  }

  count(store) {
    return this.tx([store], 'readonly', (t) => holder(t.objectStore(store).count())).then((h) => h.v || 0);
  }

  put(store, value) {
    return this.tx([store], 'readwrite', (t) => {
      t.objectStore(store).put(value);
      return value;
    });
  }

  putMany(store, values) {
    return this.tx([store], 'readwrite', (t) => {
      const os = t.objectStore(store);
      for (const v of values) os.put(v);
      return values.length;
    });
  }

  delete(store, key) {
    return this.tx([store], 'readwrite', (t) => {
      t.objectStore(store).delete(key);
    });
  }

  async getSetting(key, def = null) {
    const r = await this.get('settings', key);
    return r ? r.value : def;
  }

  setSetting(key, value) {
    return this.put('settings', { key, value });
  }

  async dumpStores(stores) {
    return this.tx(stores, 'readonly', (t) => {
      const out = {};
      for (const s of stores) out[s] = holder(t.objectStore(s).getAll());
      return out;
    }).then((o) => {
      const r = {};
      for (const k of Object.keys(o)) r[k] = o[k].v || [];
      return r;
    });
  }

  static deleteDatabase(name) {
    return new Promise((resolve, reject) => {
      const req = indexedDB.deleteDatabase(name);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
      req.onblocked = () => resolve();
    });
  }
}

function holder(req) {
  const h = { v: undefined };
  req.onsuccess = () => {
    h.v = req.result;
  };
  return h;
}

export async function storageStatus() {
  const s = { persisted: null, supported: !!(navigator.storage && navigator.storage.persist), usage: null, quota: null };
  try {
    if (navigator.storage && navigator.storage.persisted) s.persisted = await navigator.storage.persisted();
    if (navigator.storage && navigator.storage.estimate) {
      const e = await navigator.storage.estimate();
      s.usage = e.usage ?? null;
      s.quota = e.quota ?? null;
    }
  } catch {
    /* ignore */
  }
  return s;
}

export async function requestPersist() {
  try {
    if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist();
  } catch {
    /* ignore */
  }
  return false;
}
