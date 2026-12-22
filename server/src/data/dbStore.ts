import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AuditLogEntry, FacilityProfile } from '../types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DB_PATH = path.resolve(__dirname, '../../data/lifeline-db.json');

export interface PersistedDbState {
  updatedAt: string;
  facilities: FacilityProfile[];
  auditLog: AuditLogEntry[];
}

/**
 * Lightweight atomic JSON database store for facilities inventory and the
 * immutable audit trail. Survives server restarts without native C++ addons.
 */
export class DbStore {
  constructor(private readonly filePath: string = DEFAULT_DB_PATH) {}

  load(): PersistedDbState | null {
    try {
      if (!fs.existsSync(this.filePath)) return null;
      const raw = fs.readFileSync(this.filePath, 'utf-8');
      const parsed = JSON.parse(raw) as PersistedDbState;
      if (!Array.isArray(parsed.facilities) || !Array.isArray(parsed.auditLog)) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  save(facilities: FacilityProfile[], auditLog: AuditLogEntry[]): void {
    try {
      const dir = path.dirname(this.filePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const payload: PersistedDbState = {
        updatedAt: new Date().toISOString(),
        facilities,
        auditLog,
      };
      const tmpPath = `${this.filePath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf-8');
      fs.renameSync(tmpPath, this.filePath);
    } catch (err) {
      console.error('Failed to persist lifeline-db.json:', err);
    }
  }
}
