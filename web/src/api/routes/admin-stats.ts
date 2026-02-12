import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { createDB, creditTransactionTable, userTable } from "@pkg/db";

import type { Env } from "../../env";
import { requireSession } from "../lib/require-session";

export const adminStatsApi = new Hono<{ Bindings: Env }>();

function requireDB(env: Env) {
  if (!env.DB) throw new Error("DB not configured");
  return createDB({ DB: env.DB });
}

function requireAdmin(session: Awaited<ReturnType<typeof requireSession>>) {
  if (session.user.role !== "admin") {
    return new Response(JSON.stringify({ error: "Admin access required" }), {
      status: 403,
      headers: { "content-type": "application/json" },
    });
  }
  return null;
}

adminStatsApi.get("/api/admin/stats", async (c) => {
  const session = await requireSession(c);
  const err = requireAdmin(session);
  if (err) return err;

  const db = requireDB(c.env);

  const [{ count: totalUsers }] = await db.select({ count: sql<number>`count(*)` }).from(userTable);
  const [{ total: totalCreditsRaw }] = await db
    .select({ total: sql<number>`sum(${userTable.currentCredits})` })
    .from(userTable);
  const [{ count: totalTransactions }] = await db.select({ count: sql<number>`count(*)` }).from(creditTransactionTable);

  const totalCredits = Number(totalCreditsRaw || 0);

  return c.json({
    totalUsers: Number(totalUsers || 0),
    totalCredits,
    totalTransactions: Number(totalTransactions || 0),
  });
});

