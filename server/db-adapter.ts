/**
 * HaatStack Database Adapter Layer
 * ---------------------------------
 * Ek hi async API, do runtimes:
 *   - NodeAdapter  → better-sqlite3 (local dev, `npm run dev`)
 *   - D1Adapter    → Cloudflare D1 (production Workers, `wrangler deploy`)
 *
 * batch() dono jagah ATOMIC hai:
 *   - Node: real better-sqlite3 transaction ke andar statements
 *   - D1:   d1.batch() implicit transaction (ek bhi statement fail = pura rollback)
 */

export interface RunResult {
  changes: number;
}

export interface BatchStatement {
  sql: string;
  params?: unknown[];
}

export interface DbAdapter {
  get<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | null>;
  all<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  run(sql: string, params?: unknown[]): Promise<RunResult>;
  batch(statements: BatchStatement[]): Promise<RunResult[]>;
}

/* ----------------------------- Node (better-sqlite3) ----------------------------- */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function createNodeAdapter(sqlite: any): DbAdapter {
  return {
    async get<T>(sql: string, params: unknown[] = []): Promise<T | null> {
      const row = sqlite.prepare(sql).get(...params);
      return (row ?? null) as T | null;
    },

    async all<T>(sql: string, params: unknown[] = []): Promise<T[]> {
      return sqlite.prepare(sql).all(...params) as T[];
    },

    async run(sql: string, params: unknown[] = []): Promise<RunResult> {
      const info = sqlite.prepare(sql).run(...params);
      return { changes: Number(info.changes ?? 0) };
    },

    async batch(statements: BatchStatement[]): Promise<RunResult[]> {
      const results: RunResult[] = [];
      const execAll = sqlite.transaction((stmts: BatchStatement[]) => {
        for (const stmt of stmts) {
          const info = sqlite.prepare(stmt.sql).run(...(stmt.params ?? []));
          results.push({ changes: Number(info.changes ?? 0) });
        }
      });
      execAll(statements);
      return results;
    },
  };
}

/* ----------------------------- Cloudflare D1 ----------------------------- */

interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
}

interface D1Result<T> {
  results?: T[];
  meta?: { changes?: number; last_row_id?: number; duration?: number };
}

export interface MinimalD1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = Record<string, unknown>>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
}

export function createD1Adapter(d1: MinimalD1Database): DbAdapter {
  return {
    async get<T>(sql: string, params: unknown[] = []): Promise<T | null> {
      const row = await d1.prepare(sql).bind(...params).first<T>();
      return (row ?? null) as T | null;
    },

    async all<T>(sql: string, params: unknown[] = []): Promise<T[]> {
      const res = await d1.prepare(sql).bind(...params).all<T>();
      return (res.results ?? []) as T[];
    },

    async run(sql: string, params: unknown[] = []): Promise<RunResult> {
      const res = await d1.prepare(sql).bind(...params).run();
      return { changes: Number(res.meta?.changes ?? 0) };
    },

    async batch(statements: BatchStatement[]): Promise<RunResult[]> {
      const prepared = statements.map((s) => d1.prepare(s.sql).bind(...(s.params ?? [])));
      const results = await d1.batch(prepared);
      return results.map((r) => ({ changes: Number(r.meta?.changes ?? 0) }));
    },
  };
}

/**
 * Guard-assert helper: guarded statement ke turant baad use karo.
 * Agar previous statement ne 0 rows change kiye (guard fail hua),
 * to CHECK constraint violate hota hai → batch ROLLBACK ho jata hai.
 * (D1 batch aur Node transaction dono me same semantics.)
 */
export function assertChanged(): BatchStatement {
  return { sql: `INSERT INTO haatstack_asserts (v) VALUES (changes())` };
}

/** Batch ke end me assert rows clean karo (same transaction me). */
export function assertCleanup(): BatchStatement {
  return { sql: `DELETE FROM haatstack_asserts` };
}
