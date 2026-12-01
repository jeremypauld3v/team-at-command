import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CompanyStateSnapshot } from '../../../shared/types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH = path.resolve(__dirname, '../../../tac-data.sqlite');

export class TacDatabase {
  private db: DatabaseSync;

  constructor(dbPath = DB_PATH) {
    this.db = new DatabaseSync(dbPath);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS state_store (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
  }

  getJson<T>(key: string): T | null {
    const row = this.db
      .prepare('SELECT value FROM state_store WHERE key = ?')
      .get(key) as { value?: string } | undefined;
    if (!row?.value) return null;
    try {
      return JSON.parse(row.value) as T;
    } catch {
      return null;
    }
  }

  setJson(key: string, value: unknown): void {
    const stmt = this.db.prepare(`
      INSERT INTO state_store (key, value, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET
        value = excluded.value,
        updated_at = excluded.updated_at
    `);
    stmt.run(key, JSON.stringify(value), new Date().toISOString());
  }

  loadState(): CompanyStateSnapshot | null {
    const activeBp = this.loadActiveBlueprint();
    if (activeBp) {
      const bpState = this.loadBlueprintState(activeBp);
      if (bpState) return bpState;
    }
    return this.getJson<CompanyStateSnapshot>('company_snapshot');
  }

  saveState(snapshot: CompanyStateSnapshot): void {
    this.setJson('company_snapshot', snapshot);
    const bpId = snapshot?.company?.blueprintId;
    if (bpId) {
      this.setJson(`blueprint_snapshot:${bpId}`, snapshot);
      this.setJson('active_blueprint', bpId);
    }
  }

  loadActiveBlueprint(): string | null {
    return this.getJson<string>('active_blueprint');
  }

  loadBlueprintState(blueprintId: string): CompanyStateSnapshot | null {
    return this.getJson<CompanyStateSnapshot>(`blueprint_snapshot:${blueprintId}`);
  }

  saveBlueprintState(blueprintId: string, snapshot: CompanyStateSnapshot): void {
    this.setJson(`blueprint_snapshot:${blueprintId}`, snapshot);
  }
}
