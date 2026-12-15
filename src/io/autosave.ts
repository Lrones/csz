/**
 * Automatic backup of the drawing in this browser (IndexedDB). The backup never leaves the
 * device: it is only read again by CSZ on the next start, to bring back the last drawing after
 * a closed tab, a crash or a reload.
 */

const DB_NAME = 'csz';
const STORE = 'autosave';
const KEY = 'current';

export interface Backup {
  /** The drawing as .csz text (with its view settings). */
  csz: string;
  /** When it was written (ms since 1970). */
  time: number;
}

/** Where backups are kept; the browser's IndexedDB, or a stand-in in tests. */
export interface BackupStore {
  read(): Promise<Backup | null>;
  write(b: Backup): Promise<void>;
  clear(): Promise<void>;
}

function request<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

/** The browser's IndexedDB store, or null where it is not available (private mode, blocked storage). */
export function indexedDbStore(): BackupStore | null {
  let idb: IDBFactory | undefined;
  try {
    idb = globalThis.indexedDB;
  } catch {
    idb = undefined;
  }
  if (!idb) return null;
  let db: Promise<IDBDatabase> | null = null;
  const open = () =>
    (db ??= new Promise<IDBDatabase>((resolve, reject) => {
      const r = idb!.open(DB_NAME, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    }));
  const tx = async (mode: IDBTransactionMode) => (await open()).transaction(STORE, mode).objectStore(STORE);
  return {
    async read() {
      const v = await request((await tx('readonly')).get(KEY));
      return v && typeof v.csz === 'string' && typeof v.time === 'number' ? (v as Backup) : null;
    },
    async write(b) {
      await request((await tx('readwrite')).put(b, KEY));
    },
    async clear() {
      await request((await tx('readwrite')).delete(KEY));
    },
  };
}

/**
 * Writes the drawing a moment after it changes (several quick changes give one write). `get`
 * returns the drawing to keep, or null for an empty one (which removes the backup).
 */
export class Autosave {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private last = '';
  enabled = true;

  constructor(
    private readonly store: BackupStore | null,
    private readonly get: () => string | null,
    private readonly delay = 800,
    private readonly now = () => Date.now(),
  ) {}

  get available(): boolean {
    return this.store !== null;
  }

  /** The drawing changed: save it soon. */
  changed(): void {
    if (!this.enabled || !this.store) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), this.delay);
  }

  /** Saves now (also when the page is hidden or closed). */
  async flush(): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (!this.enabled || !this.store) return;
    const csz = this.get();
    if (csz === this.last) return;
    this.last = csz ?? '';
    try {
      if (csz === null) await this.store.clear();
      else await this.store.write({ csz, time: this.now() });
    } catch {
      // Storage full or blocked: the drawing is simply not backed up.
    }
  }

  /** The backup from the last session, if any. */
  async restore(): Promise<Backup | null> {
    if (!this.store) return null;
    try {
      const b = await this.store.read();
      if (b) this.last = b.csz;
      return b;
    } catch {
      return null;
    }
  }

  /** Removes the backup (switched off in the settings). */
  async clear(): Promise<void> {
    clearTimeout(this.timer);
    this.last = '';
    try {
      await this.store?.clear();
    } catch {
      /* nothing kept anyway */
    }
  }
}

/** "3 min ago", "yesterday 14:05"… for the restore message. */
export function backupAge(time: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - time) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const d = new Date(time);
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const day = (t: number) => new Date(t).toDateString();
  if (day(time) === day(now)) return `today ${hm}`;
  if (day(time) === day(now - 86400000)) return `yesterday ${hm}`;
  return `${d.toLocaleDateString()} ${hm}`;
}
