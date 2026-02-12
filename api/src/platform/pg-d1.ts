// 这个模块把 Postgres 包装成接近 D1 的 prepare/bind/run 接口，方便复用原有路由代码。
import { Pool } from "pg";

import type { D1Database, D1PreparedStatement, D1Result } from "../env";

function normalizeSql(sqlText: string) {
  let index = 0;
  let inSingleQuote = false;
  let inDoubleQuote = false;
  let escaped = false;
  let result = "";

  for (const char of sqlText) {
    if (escaped) {
      result += char;
      escaped = false;
      continue;
    }

    if (char === "\\") {
      result += char;
      escaped = true;
      continue;
    }

    if (char === "'" && !inDoubleQuote) {
      inSingleQuote = !inSingleQuote;
      result += char;
      continue;
    }

    if (char === "\"" && !inSingleQuote) {
      inDoubleQuote = !inDoubleQuote;
      result += char;
      continue;
    }

    if (char === "?" && !inSingleQuote && !inDoubleQuote) {
      index += 1;
      result += `$${index}`;
      continue;
    }

    result += char;
  }

  return result;
}

function createResult<T>(duration: number, changes: number, rows: T[]): D1Result<T> {
  return {
    success: true,
    meta: {
      changes,
      duration,
      last_row_id: null
    },
    results: rows
  };
}

class PgD1PreparedStatement implements D1PreparedStatement {
  private readonly values: unknown[];

  constructor(
    private readonly pool: Pool,
    private readonly sqlText: string,
    values?: unknown[]
  ) {
    this.values = values ?? [];
  }

  bind(...values: unknown[]) {
    return new PgD1PreparedStatement(this.pool, this.sqlText, values);
  }

  async first<T = Record<string, unknown>>(column?: string): Promise<T | null> {
    const statement = normalizeSql(this.sqlText);
    const startedAt = Date.now();
    const result = await this.pool.query(statement, this.values);
    createResult(Date.now() - startedAt, result.rowCount ?? 0, result.rows);
    const row = result.rows[0] as Record<string, unknown> | undefined;
    if (!row) return null;
    if (column) {
      return (row[column] as T | undefined) ?? null;
    }
    return row as T;
  }

  async run<T = Record<string, unknown>>() {
    const statement = normalizeSql(this.sqlText);
    const startedAt = Date.now();
    const result = await this.pool.query(statement, this.values);
    return createResult(Date.now() - startedAt, result.rowCount ?? 0, result.rows as T[]);
  }

  async all<T = Record<string, unknown>>() {
    const statement = normalizeSql(this.sqlText);
    const startedAt = Date.now();
    const result = await this.pool.query(statement, this.values);
    return createResult(Date.now() - startedAt, result.rowCount ?? 0, result.rows as T[]);
  }
}

export class PgD1Database implements D1Database {
  constructor(public readonly __pool: Pool) {}

  prepare(sqlText: string) {
    return new PgD1PreparedStatement(this.__pool, sqlText);
  }
}
