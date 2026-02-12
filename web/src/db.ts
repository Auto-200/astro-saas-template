import { createDB } from "@pkg/db";

export function getDBFromEnv(env: { DB?: D1Database }) {
  return createDB(env);
}

