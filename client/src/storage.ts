import type {
  AgentStatus,
  BlueprintId,
  CompanyStateSnapshot,
  ZoneId,
} from '../../shared/types';

const DB_NAME = 'tac_studio_db';
const DB_VERSION = 1;
const STORE_NAME = 'kv';

export interface ProjectAgentVisualState {
  status: AgentStatus;
  currentZone: ZoneId;
  targetZone: ZoneId;
  speech: string;
  carryingItem: string | null;
  progress: number;
  currentTaskId: string | null;
}

export interface TacMultiBlueprintStore {
  version: 2;
  activeBlueprintId: BlueprintId;
  blueprints: Partial<Record<BlueprintId, CompanyStateSnapshot>>;
  projectAgentStates: Record<string, Record<string, ProjectAgentVisualState>>;
  updatedAt: string;
}

export interface TacBackupPayload {
  app: 'TeamAtCommand';
  formatVersion: 2;
  exportedAt: string;
  store: TacMultiBlueprintStore;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;
let writeChain: Promise<void> = Promise.resolve();

function openTacDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

export async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openTacDb();
  if (!db) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      return null;
    }
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export function idbSet(key: string, value: unknown): Promise<void> {
  const snapshot = JSON.parse(JSON.stringify(value));
  writeChain = writeChain
    .catch(() => {})
    .then(async () => {
      const db = await openTacDb();
      if (!db) {
        try {
          localStorage.setItem(key, JSON.stringify(snapshot));
        } catch {
          // ignore storage quota fallback error
        }
        return;
      }
      await new Promise<void>((resolve) => {
        try {
          const tx = db.transaction(STORE_NAME, 'readwrite');
          tx.objectStore(STORE_NAME).put(snapshot, key);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
          tx.onabort = () => resolve();
        } catch {
          resolve();
        }
      });
    });
  return writeChain;
}

export function idbFlush(): Promise<void> {
  return writeChain.catch(() => {});
}
