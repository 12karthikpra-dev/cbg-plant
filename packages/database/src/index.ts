import fs from 'node:fs';
import path from 'node:path';
import { Pool, type PoolClient } from 'pg';
import { PGlite } from '@electric-sql/pglite';

export type DatabaseZone = 'commercial' | 'internal-erp' | 'historian' | 'exchange';

export interface QueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number;
}

export interface DbTx {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResult<T>>;
}

export interface DbClient extends DbTx {
  readonly zone: DatabaseZone;
  readonly mode: 'POSTGRES' | 'EMBEDDED_PGLITE';
  exec(sql: string): Promise<void>;
  withTransaction<T>(fn: (tx: DbTx) => Promise<T>): Promise<T>;
  healthCheck(): Promise<boolean>;
  close(): Promise<void>;
}

class PostgresPoolClient implements DbClient {
  readonly mode = 'POSTGRES' as const;
  private pool: Pool;

  constructor(readonly zone: DatabaseZone, connectionString: string) {
    this.pool = new Pool({
      connectionString,
      max: 20,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    });
  }

  async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<QueryResult<T>> {
    const res = await this.pool.query(sql, params);
    return { rows: res.rows as T[], rowCount: res.rowCount ?? res.rows.length };
  }

  async exec(sql: string): Promise<void> {
    await this.pool.query(sql);
  }

  async withTransaction<T>(fn: (tx: DbTx) => Promise<T>): Promise<T> {
    const client: PoolClient = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const tx: DbTx = {
        async query<R = Record<string, unknown>>(sql: string, params: unknown[] = []) {
          const res = await client.query(sql, params);
          return { rows: res.rows as R[], rowCount: res.rowCount ?? res.rows.length };
        },
      };
      const result = await fn(tx);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async healthCheck(): Promise<boolean> {
    try {
      await this.pool.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

class EmbeddedPgliteClient implements DbClient {
  readonly mode = 'EMBEDDED_PGLITE' as const;
  private pg: PGlite;
  private readyPromise: Promise<void>;

  constructor(readonly zone: DatabaseZone, dataDir?: string) {
    if (dataDir && dataDir !== ':memory:') {
      fs.mkdirSync(dataDir, { recursive: true });
      this.pg = new PGlite(dataDir);
    } else {
      this.pg = new PGlite();
    }
    this.readyPromise = this.pg.waitReady;
  }

  async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<QueryResult<T>> {
    await this.readyPromise;
    const res = await this.pg.query<T>(sql, params);
    return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
  }

  async exec(sql: string): Promise<void> {
    await this.readyPromise;
    await this.pg.exec(sql);
  }

  async withTransaction<T>(fn: (tx: DbTx) => Promise<T>): Promise<T> {
    await this.readyPromise;
    return this.pg.transaction(async (pgTx) => {
      const tx: DbTx = {
        async query<R = Record<string, unknown>>(sql: string, params: unknown[] = []) {
          const res = await pgTx.query<R>(sql, params);
          return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
        },
      };
      return fn(tx);
    });
  }

  async healthCheck(): Promise<boolean> {
    try {
      await this.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }

  async close(): Promise<void> {
    await this.readyPromise;
    await this.pg.close();
  }
}

export interface CreateZoneDatabaseOptions {
  zone: DatabaseZone;
  connectionString?: string;
  localDataDir?: string;
}

export function createZoneDatabase(opts: CreateZoneDatabaseOptions): DbClient {
  const url = (opts.connectionString || '').trim();
  if (url.startsWith('postgres://') || url.startsWith('postgresql://')) {
    return new PostgresPoolClient(opts.zone, url);
  }
  const targetDir = url.startsWith('pglite://')
    ? url.replace(/^pglite:\/\//, '')
    : opts.localDataDir;
  return new EmbeddedPgliteClient(opts.zone, targetDir);
}

export async function runZoneMigrations(db: DbClient, migrationsDir: string): Promise<string[]> {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS _schema_migrations (
      version TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  if (!fs.existsSync(migrationsDir)) {
    return [];
  }

  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql') && !f.endsWith('.down.sql'))
    .sort();

  const existing = await db.query<{ version: string }>('SELECT version FROM _schema_migrations');
  const appliedSet = new Set(existing.rows.map((r) => r.version));
  const newlyApplied: string[] = [];

  for (const file of files) {
    const version = file.split('_')[0];
    if (appliedSet.has(version)) continue;
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf-8');
    await db.exec('BEGIN');
    try {
      await db.exec(sql);
      await db.query('INSERT INTO _schema_migrations (version, name) VALUES ($1, $2)', [version, file]);
      await db.exec('COMMIT');
      newlyApplied.push(file);
    } catch (err) {
      await db.exec('ROLLBACK').catch(() => {});
      throw err;
    }
  }
  return newlyApplied;
}

export async function rollbackLastMigration(db: DbClient, migrationsDir: string): Promise<string | null> {
  const res = await db.query<{ version: string; name: string }>(
    'SELECT version, name FROM _schema_migrations ORDER BY version DESC LIMIT 1'
  );
  if (res.rows.length === 0) return null;
  const latest = res.rows[0];
  const downName = latest.name.replace(/\.sql$/, '.down.sql');
  const downPath = path.join(migrationsDir, downName);
  if (!fs.existsSync(downPath)) {
    throw new Error(`Rollback SQL file not found: ${downPath}`);
  }
  const downSql = fs.readFileSync(downPath, 'utf-8');
  await db.exec('BEGIN');
  try {
    await db.exec(downSql);
    await db.query('DELETE FROM _schema_migrations WHERE version = $1', [latest.version]);
    await db.exec('COMMIT');
    return downName;
  } catch (err) {
    await db.exec('ROLLBACK').catch(() => {});
    throw err;
  }
}
