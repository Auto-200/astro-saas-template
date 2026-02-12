// Postgres DB factory using node-postgres.
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import * as schema from "./schema";

type QueryablePool = {
  query: (...args: any[]) => any;
};

export type DbEnv = {
  DATABASE_URL?: string;
  DB?: string | Pool | QueryablePool | { __pool?: Pool | QueryablePool } | null;
};

const poolByUrl = new Map<string, Pool>();

function getOrCreatePoolFromUrl(databaseUrl: string) {
  const cached = poolByUrl.get(databaseUrl);
  if (cached) return cached;

  const pool = new Pool({ connectionString: databaseUrl });
  poolByUrl.set(databaseUrl, pool);
  return pool;
}

function resolvePool(env: DbEnv) {
  if (env.DB instanceof Pool) return env.DB;
  if (env.DB && typeof env.DB === "object" && typeof (env.DB as QueryablePool).query === "function") {
    return env.DB as Pool;
  }
  if (typeof env.DB === "string" && env.DB.trim()) {
    return getOrCreatePoolFromUrl(env.DB);
  }
  if (env.DB && typeof env.DB === "object" && env.DB.__pool instanceof Pool) {
    return env.DB.__pool;
  }
  if (env.DB && typeof env.DB === "object" && env.DB.__pool && typeof env.DB.__pool.query === "function") {
    return env.DB.__pool as Pool;
  }
  if (env.DATABASE_URL && env.DATABASE_URL.trim()) {
    return getOrCreatePoolFromUrl(env.DATABASE_URL);
  }

  throw new Error("DATABASE_URL/DB is not set");
}

export function createDB(env: DbEnv, opts?: { logger?: boolean }) {
  const pool = resolvePool(env);
  return drizzle(pool, {
    schema,
    logger: opts?.logger ?? false
  });
}
