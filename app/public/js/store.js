// Everything the app knows, kept in memory and saved on this device straight away.
// Each entry remembers whether the Google Sheet has seen its latest change.
import { CLEAN, cleanSettings, okRecord } from './core.js';

export const TABLES = ['settings', 'coins', 'records', 'repeats', 'queries'];

// "Saved" means written to the disk itself, so a sudden switch-off loses nothing.
const STRICT = { durability: 'strict' };

export class Store extends EventTarget {
  /** entry: { key, table, id, data, rev, dirty, deleted, synced } */
  constructor(name = 'my-coins') {
    super();
    this.name = name;
    this.entries = new Map();
    this.meta = {};
    this.cache = {};
    this.saving = Promise.resolve();
    this.turn = 0; // counts the changes made here
  }

  async open() {
    try {
      this.db = await new Promise((ok, fail) => {
        const q = indexedDB.open(this.name, 1);
        q.onupgradeneeded = () => {
          q.result.createObjectStore('entries', { keyPath: 'key' });
          q.result.createObjectStore('meta');
        };
        q.onsuccess = () => ok(q.result);
        q.onerror = () => fail(q.error);
        q.onblocked = () => fail(new Error('blocked'));
      });
    } catch {
      this.db = null; // private window or blocked storage: works until the page is closed
    }
    await this.load();
    if (this.db && 'BroadcastChannel' in globalThis) {
      this.channel = new BroadcastChannel(this.name);
      this.channel.onmessage = async () => { await this.saving.catch(() => {}); await this.load(); this.changed(); };
    }
    return this;
  }

  async load() {
    if (!this.db) return;
    const turn = this.turn;
    const t = this.db.transaction(['entries', 'meta']);
    const get = (q) => new Promise((ok, fail) => { q.onsuccess = () => ok(q.result); q.onerror = () => fail(q.error); });
    const [entries, keys, values] = await Promise.all([get(t.objectStore('entries').getAll()), get(t.objectStore('meta').getAllKeys()), get(t.objectStore('meta').getAll())]);
    // Something changed here while reading: what was read is already old, so read again.
    if (turn !== this.turn) { await this.saving.catch(() => {}); return this.load(); }
    this.entries = new Map(entries.map((e) => [e.key, e]));
    this.meta = Object.fromEntries(keys.map((k, i) => [k, values[i]]));
    this.cache = {};
  }

  // ---------- reading ----------

  all(table) {
    return (this.cache[table] ??= [...this.entries.values()].filter((e) => e.table === table && !e.deleted).map((e) => e.data));
  }
  get(table, id) {
    const e = this.entries.get(`${table}/${id}`);
    return e && !e.deleted ? e.data : undefined;
  }
  get settings() { return this.get('settings', 'settings') ?? cleanSettings({}); }
  get coins() { return (this.cache.sorted ??= [...this.all('coins')].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name))); }
  get byId() { return (this.cache.byId ??= new Map(this.all('coins').map((c) => [c.id, c]))); }
  get waiting() { return [...this.entries.values()].filter((e) => e.dirty).length; }

  // ---------- changing ----------

  /** changes: [[table, item] or [table, id, null]]. Saved together or not at all. */
  async write(changes, { dirty = true } = {}) {
    const touched = [];
    for (const [table, item, gone] of changes) {
      const removed = gone === null;
      const data = removed ? null : CLEAN[table](item), id = removed ? item : data.id;
      if (!id) throw new Error('An entry needs an ID.');
      const key = `${table}/${id}`, old = this.entries.get(key);
      if (removed) {
        if (!old) continue;
        // Without a Sheet nothing else needs to hear about it. With one, keep a note until it does.
        touched.push(this.meta.sheetId ? { ...old, deleted: true, dirty: true, rev: old.rev + 1 } : { key, drop: true });
      } else {
        if (table === 'records' && !okRecord(data)) throw new Error('A record needs a date and an amount.');
        touched.push({ key, table, id, data, rev: (old?.rev ?? 0) + 1, dirty, deleted: false, synced: old?.synced ?? false });
      }
    }
    return this.commit(touched);
  }

  put(table, item) { return this.write([[table, item]]); }

  /** Puts entries in memory and on the device. Used directly by the Sheet sync. */
  async commit(entries, meta) {
    const undo = entries.map((e) => [e.key, this.entries.get(e.key)]), oldMeta = this.meta;
    this.turn++;
    for (const e of entries) e.drop ? this.entries.delete(e.key) : this.entries.set(e.key, e);
    if (meta) this.meta = Object.fromEntries(Object.entries({ ...this.meta, ...meta }).filter(([, v]) => v !== null));
    this.changed();
    const job = this.saving.catch(() => {}).then(() => this.persist(entries, meta));
    this.saving = job;
    try {
      await job;
    } catch (err) {
      for (const [k, e] of undo) e ? this.entries.set(k, e) : this.entries.delete(k);
      this.meta = oldMeta;
      this.changed();
      throw new Error('This device could not save. Is its storage full?', { cause: err });
    }
    this.channel?.postMessage(1);
  }

  setMeta(meta) { return this.commit([], meta); }

  persist(entries, meta) {
    if (!this.db) return;
    return new Promise((ok, fail) => {
      const t = this.db.transaction(['entries', 'meta'], 'readwrite', STRICT);
      for (const e of entries) e.drop ? t.objectStore('entries').delete(e.key) : t.objectStore('entries').put(e);
      for (const [k, v] of Object.entries(meta ?? {})) v === null ? t.objectStore('meta').delete(k) : t.objectStore('meta').put(v, k);
      t.oncomplete = ok;
      t.onerror = t.onabort = () => fail(t.error);
    });
  }

  changed() {
    this.cache = {};
    this.dispatchEvent(new Event('change'));
  }

  // ---------- backup ----------

  backup() {
    return { app: 'my-coins', version: 1, made: new Date().toISOString(), ...Object.fromEntries(TABLES.map((t) => [t, this.all(t)])) };
  }

  /** Puts back what the backup holds. Things added since the backup stay. */
  async restore(b) {
    if (b?.app !== 'my-coins' || !Array.isArray(b.records) || !Array.isArray(b.coins)) throw new Error('This is not a My Coins backup file.');
    const changes = [];
    for (const t of TABLES) for (const item of b[t] ?? []) {
      if (!item?.id || (t === 'records' && !okRecord(CLEAN.records(item)))) continue;
      if (JSON.stringify(CLEAN[t](item)) !== JSON.stringify(this.get(t, item.id))) changes.push([t, item]);
    }
    await this.write(changes);
    return changes.length;
  }

  /** Forgets everything on this device. The Google Sheet is not touched. */
  async erase() {
    await this.saving.catch(() => {});
    this.entries.clear();
    this.meta = {};
    if (this.db) {
      await new Promise((ok, fail) => {
        const t = this.db.transaction(['entries', 'meta'], 'readwrite', STRICT);
        t.objectStore('entries').clear();
        t.objectStore('meta').clear();
        t.oncomplete = ok;
        t.onerror = () => fail(t.error);
      });
    }
    this.changed();
    this.channel?.postMessage(1);
  }
}
