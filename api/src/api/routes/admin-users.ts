import { Hono } from "hono";
import { z } from "zod";
import { desc, eq, sql } from "drizzle-orm";
import { createDB, creditTransactionTable, userTable } from "@pkg/db";

import type { Env } from "../../env";
import { requireSession } from "../lib/require-session";

export const adminUsersApi = new Hono<{ Bindings: Env }>();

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

const listSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(10),
  email: z.string().optional(),
});

adminUsersApi.get("/api/admin/users", async (c) => {
  const session = await requireSession(c);
  const err = requireAdmin(session);
  if (err) return err;

  const parsed = listSchema.safeParse(c.req.query());
  if (!parsed.success) return c.json({ error: "Invalid query" }, 400);

  const { page, pageSize, email } = parsed.data;
  const offset = (page - 1) * pageSize;

  const db = requireDB(c.env);
  const whereClause = email ? sql`${userTable.email} LIKE ${`%${email}%`}` : undefined;

  const [{ count }] = await db
    .select({ count: sql<number>`count(*)` })
    .from(userTable)
    .where(whereClause);

  const users = await db.query.userTable.findMany({
    columns: {
      id: true,
      email: true,
      firstName: true,
      lastName: true,
      role: true,
      emailVerified: true,
      createdAt: true,
    },
    where: whereClause,
    orderBy: (u, { desc }) => [desc(u.createdAt)],
    limit: pageSize,
    offset,
  });

  const transformed = users.map((u) => ({
    id: u.id,
    email: u.email,
    name: u.firstName && u.lastName ? `${u.firstName} ${u.lastName}` : null,
    role: u.role,
    status: u.emailVerified ? ("active" as const) : ("inactive" as const),
    createdAt: u.createdAt,
  }));

  return c.json({
    users: transformed,
    totalCount: count,
    page,
    pageSize,
    totalPages: Math.ceil(count / pageSize),
  });
});

adminUsersApi.get("/api/admin/users/:userId", async (c) => {
  const session = await requireSession(c);
  const err = requireAdmin(session);
  if (err) return err;

  const userId = c.req.param("userId");
  const db = requireDB(c.env);

  const user = await db.query.userTable.findFirst({
    where: eq(userTable.id, userId),
    columns: {
      id: true,
      email: true,
      firstName: true,
      lastName: true,
      role: true,
      emailVerified: true,
      avatar: true,
      createdAt: true,
      updatedAt: true,
      signUpIpAddress: true,
      googleAccountId: true,
      currentCredits: true,
      lastCreditRefreshAt: true,
    },
  });
  if (!user) return c.json({ error: "User not found" }, 404);

  const transactions = await db.query.creditTransactionTable.findMany({
    where: eq(creditTransactionTable.userId, userId),
    orderBy: [desc(creditTransactionTable.createdAt)],
    limit: 10,
  });

  return c.json({ user, transactions });
});
