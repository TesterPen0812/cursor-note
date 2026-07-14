import Database from 'better-sqlite3';
import type { SessionDetail, SessionSettings } from '@workspace/session-core';

/**
 * Local persistence contract used by the Electron bridge. Deliberately simpler
 * than session-core's granular `StorageProvider`: the bridge keeps each session
 * fully in memory and writes the whole `SessionDetail` as a JSON blob whenever
 * it changes. Sessions are small (text + data-URI screenshots) and this keeps
 * the read/write path trivially correct.
 */
export interface SessionStore {
  init(): void;
  getSettings(): SessionSettings | null;
  saveSettings(settings: SessionSettings): void;
  upsertSession(detail: SessionDetail): void;
  deleteSession(id: string): void;
  listSessions(): SessionDetail[];
  loadSession(id: string): SessionDetail | null;
  close(): void;
}

interface DataRow {
  data: string;
}

export class SqliteSessionStore implements SessionStore {
  private readonly db: Database.Database;

  constructor(dbPath: string) {
    this.db = new Database(dbPath);
  }

  init(): void {
    this.db.pragma('journal_mode = WAL');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        started_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        data TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS app_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        data TEXT NOT NULL
      );
    `);
  }

  getSettings(): SessionSettings | null {
    const row = this.db
      .prepare('SELECT data FROM app_settings WHERE id = 1')
      .get() as DataRow | undefined;
    return row ? (JSON.parse(row.data) as SessionSettings) : null;
  }

  saveSettings(settings: SessionSettings): void {
    this.db
      .prepare(
        `INSERT INTO app_settings (id, data) VALUES (1, @data)
         ON CONFLICT(id) DO UPDATE SET data = excluded.data`,
      )
      .run({ data: JSON.stringify(settings) });
  }

  upsertSession(detail: SessionDetail): void {
    this.db
      .prepare(
        `INSERT INTO sessions (id, started_at, updated_at, data)
         VALUES (@id, @startedAt, @updatedAt, @data)
         ON CONFLICT(id) DO UPDATE SET
           started_at = excluded.started_at,
           updated_at = excluded.updated_at,
           data = excluded.data`,
      )
      .run({
        id: detail.session.id,
        startedAt: detail.session.startedAt,
        updatedAt: new Date().toISOString(),
        data: JSON.stringify(detail),
      });
  }

  deleteSession(id: string): void {
    this.db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
  }

  listSessions(): SessionDetail[] {
    const rows = this.db
      .prepare('SELECT data FROM sessions ORDER BY started_at DESC')
      .all() as DataRow[];
    return rows.map((row) => JSON.parse(row.data) as SessionDetail);
  }

  loadSession(id: string): SessionDetail | null {
    const row = this.db
      .prepare('SELECT data FROM sessions WHERE id = ?')
      .get(id) as DataRow | undefined;
    return row ? (JSON.parse(row.data) as SessionDetail) : null;
  }

  close(): void {
    this.db.close();
  }
}
