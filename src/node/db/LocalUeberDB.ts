import DirtyImport from 'dirty-ts';
import { promisify } from 'node:util';

const Dirty: any = (DirtyImport as any).default ?? DirtyImport;

const simpleGlobToRegExp = (s: string) =>
  s.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');

const createFindRegex = (key: string, notKey?: string) => {
  let regex = `^(?=${simpleGlobToRegExp(key)}$)`;
  if (notKey != null) regex += `(?!${simpleGlobToRegExp(notKey)}$)`;
  return new RegExp(regex);
};

const cloneIn = (obj: any, key = ''): any => {
  if (obj == null || typeof obj !== 'object') return obj;
  if (typeof obj.toJSON === 'function') return cloneIn(obj.toJSON(key));
  if (obj instanceof Date) {
    const copy = new Date();
    copy.setTime(obj.getTime());
    return copy;
  }
  if (Array.isArray(obj)) return obj.map((item, i) => cloneIn(item, String(i)));
  if (obj instanceof Object) {
    const copy: Record<string, any> = {};
    for (const attr of Object.keys(obj)) copy[attr] = cloneIn(obj[attr], attr);
    return copy;
  }
  throw new Error("Unable to copy obj! Its type isn't supported.");
};

const cloneOut = <T>(v: T): T => {
  if (v == null || typeof v !== 'object') return v;
  try {
    return structuredClone(v);
  } catch {
    return cloneIn(v);
  }
};

class DirtyBackend {
  db: any = null;
  settings: any;
  constructor(settings: any) {
    this.settings = settings && settings.filename ? { ...settings } : { filename: null };
  }
  init(callback: (err?: any) => void) {
    this.db = new Dirty(this.settings.filename);
    this.db.on('load', () => callback());
  }
  get(key: string, callback: (err: any, val?: any) => void) {
    callback(null, this.db.get(key));
  }
  findKeys(key: string, notKey: string | undefined, callback: (err: any, keys?: string[]) => void) {
    const keys: string[] = [];
    const regex = createFindRegex(key, notKey);
    this.db.forEach((k: string) => {
      if (k.search(regex) !== -1) keys.push(k);
    });
    callback(null, keys);
  }
  set(key: string, value: any, callback: (err?: any) => void) {
    this.db.set(key, value, callback);
  }
  remove(key: string, callback: (err?: any) => void) {
    this.db.rm(key, callback);
  }
  close(callback?: () => void) {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
    if (callback) callback();
  }
}

class MemoryBackend {
  map = new Map<string, any>();
  init(callback: () => void) {
    callback();
  }
  get(key: string, callback: (err: any, val?: any) => void) {
    callback(null, this.map.has(key) ? this.map.get(key) : null);
  }
  findKeys(key: string, notKey: string | undefined, callback: (err: any, keys?: string[]) => void) {
    const regex = createFindRegex(key, notKey);
    const keys: string[] = [];
    for (const k of this.map.keys()) {
      if (k.search(regex) !== -1) keys.push(k);
    }
    callback(null, keys);
  }
  set(key: string, value: any, callback: (err?: any) => void) {
    this.map.set(key, value);
    callback();
  }
  remove(key: string, callback: (err?: any) => void) {
    this.map.delete(key);
    callback();
  }
  close(callback?: () => void) {
    this.map.clear();
    if (callback) callback();
  }
}

export class Database {
  type: string;
  dbSettings: any;
  wrapperSettings: any;
  _logger: any;
  wrappedDB: any;
  locks = new Map<string, Promise<void>>();
  metrics: Record<string, number> = {
    lockAwaits: 0,
    lockAcquires: 0,
    lockReleases: 0,
    reads: 0,
    readsFailed: 0,
    readsFinished: 0,
    readsFromCache: 0,
    readsFromDb: 0,
    readsFromDbFailed: 0,
    readsFromDbFinished: 0,
    writes: 0,
    writesFailed: 0,
    writesFinished: 0,
    writesObsoleted: 0,
    writesToDb: 0,
    writesToDbFailed: 0,
    writesToDbFinished: 0,
    writesToDbRetried: 0,
  };

  constructor(type: string, dbSettings: any, wrapperSettings?: any, logger: any = null) {
    this.type = type || 'dirty';
    this.dbSettings = dbSettings;
    this.wrapperSettings = wrapperSettings ?? null;
    this._logger = logger;
  }

  private async withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    while (this.locks.has(key)) {
      this.metrics.lockAwaits++;
      await this.locks.get(key);
    }
    this.metrics.lockAcquires++;
    let resolve!: () => void;
    const p = new Promise<void>((r) => {
      resolve = r;
    });
    this.locks.set(key, p);
    try {
      return await fn();
    } finally {
      this.metrics.lockReleases++;
      this.locks.delete(key);
      resolve();
    }
  }

  async init() {
    const raw =
      this.type === 'memory'
        ? new MemoryBackend()
        : new DirtyBackend(this.dbSettings);
    this.wrappedDB = {
      init: promisify(raw.init.bind(raw)),
      get: promisify(raw.get.bind(raw)),
      findKeys: promisify(raw.findKeys.bind(raw)),
      set: promisify(raw.set.bind(raw)),
      remove: promisify(raw.remove.bind(raw)),
      close: promisify(raw.close.bind(raw)),
    };
    await this.wrappedDB.init();
  }

  async flush() {}
  async doShutdown() {}

  async get(key: string) {
    return this.withLock(key, async () => {
      this.metrics.reads++;
      this.metrics.readsFromDb++;
      try {
        const val = await this.wrappedDB.get(key);
        this.metrics.readsFromDbFinished++;
        this.metrics.readsFinished++;
        return cloneOut(val ?? null);
      } catch (err) {
        this.metrics.readsFromDbFailed++;
        this.metrics.readsFailed++;
        this.metrics.readsFromDbFinished++;
        this.metrics.readsFinished++;
        throw err;
      }
    });
  }

  async set(key: string, value: any) {
    const cloned = cloneIn(value);
    return this.withLock(key, async () => {
      this.metrics.writes++;
      this.metrics.writesToDb++;
      try {
        if (cloned == null) {
          await this.wrappedDB.remove(key);
        } else {
          await this.wrappedDB.set(key, cloned);
        }
        this.metrics.writesToDbFinished++;
        this.metrics.writesFinished++;
      } catch (err) {
        this.metrics.writesToDbFailed++;
        this.metrics.writesFailed++;
        this.metrics.writesToDbFinished++;
        this.metrics.writesFinished++;
        throw err;
      }
    });
  }

  async remove(key: string) {
    await this.set(key, null);
  }

  async findKeys(key: string, notKey?: string) {
    const keys = await this.wrappedDB.findKeys(key, notKey);
    return cloneOut(keys || []);
  }

  async findKeysPaged(key: string, notKey: string | undefined, options: { limit: number; after?: string }) {
    if (!options || !Number.isInteger(options.limit) || options.limit <= 0) {
      throw new Error('findKeysPaged requires a positive integer limit');
    }
    const all: string[] = (await this.wrappedDB.findKeys(key, notKey)) || [];
    all.sort();
    let start = 0;
    if (options.after != null) {
      let lo = 0;
      let hi = all.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (all[mid] <= options.after) lo = mid + 1;
        else hi = mid;
      }
      start = lo;
    }
    return cloneOut(all.slice(start, start + options.limit));
  }

  async getSub(key: string, sub: string[]) {
    return this.withLock(key, async () => {
      let v = await this.wrappedDB.get(key);
      for (const k of sub) {
        if (typeof v !== 'object' || (v != null && !Object.prototype.hasOwnProperty.call(v, k)) || k === '__proto__') {
          v = null;
        }
        if (v == null) break;
        v = v[k];
      }
      return cloneOut(v ?? null);
    });
  }

  async setSub(key: string, sub: string[], value: any) {
    const cloned = cloneIn(value);
    return this.withLock(key, async () => {
      const fullValue = await this.wrappedDB.get(key);
      const base: { fullValue: any } = { fullValue: fullValue == null ? null : cloneOut(fullValue) };
      let ptrObj: any = base;
      let ptrProp = 'fullValue';
      for (let i = 0; i < sub.length; i++) {
        if (sub[i] === '__proto__') {
          throw new Error('Modifying object prototype is not supported for security reasons');
        }
        let o = ptrObj[ptrProp];
        if (o == null) {
          o = {};
          ptrObj[ptrProp] = o;
        }
        if (typeof o !== 'object') {
          throw new TypeError(`Cannot set property ${JSON.stringify(sub[i])} on non-object`);
        }
        ptrObj = o;
        ptrProp = sub[i];
      }
      if (cloned == null) delete ptrObj[ptrProp];
      else ptrObj[ptrProp] = cloned;

      if (base.fullValue == null) {
        await this.wrappedDB.remove(key);
      } else {
        await this.wrappedDB.set(key, base.fullValue);
      }
    });
  }

  async close() {
    if (this.wrappedDB) {
      await this.wrappedDB.close();
      this.wrappedDB = null;
    }
  }
}

export default Database;
