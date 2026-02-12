import { Hono } from "hono";
import { z } from "zod";
import { and, desc, eq, or, sql } from "drizzle-orm";

import type { Env } from "../../env";
import { createDB, agentConversationTable, agentMessageTable } from "@pkg/db";
import { requireSession } from "../lib/require-session";

export const agentConversationApi = new Hono<{ Bindings: Env }>();

function requireDB(env: Env) {
  if (!env.DB) throw new Error("DB not configured");
  return createDB({ DB: env.DB });
}

const createConversationSchema = z.object({
  title: z.string().max(255).optional(),
});

agentConversationApi.post("/api/agent/conversations", async (c) => {
  const session = await requireSession(c);
  const body = await c.req.json().catch(() => null);
  const parsed = createConversationSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "Invalid input" }, 400);

  const title = (parsed.data.title ?? "").trim() || "New Conversation";
  const durableObjectId = crypto.randomUUID();

  const db = requireDB(c.env);
  const [conversation] = await db
    .insert(agentConversationTable)
    .values({
      userId: session.userId,
      title,
      durableObjectId,
    })
    .returning();

  return c.json({ conversation });
});

agentConversationApi.get("/api/agent/conversations", async (c) => {
  const session = await requireSession(c);
  const db = requireDB(c.env);

  const conversations = await db
    .select()
    .from(agentConversationTable)
    .where(eq(agentConversationTable.userId, session.userId))
    .orderBy(desc(agentConversationTable.updatedAt));

  return c.json({ conversations });
});

const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

agentConversationApi.get("/api/agent/conversations/:conversationId", async (c) => {
  const session = await requireSession(c);
  const conversationId = c.req.param("conversationId");
  const parsed = paginationSchema.safeParse(c.req.query());
  if (!parsed.success) return c.json({ error: "Invalid pagination" }, 400);

  const { page, pageSize } = parsed.data;
  const db = requireDB(c.env);

  const [conversation] = await db
    .select()
    .from(agentConversationTable)
    .where(
      and(
        or(eq(agentConversationTable.id, conversationId), eq(agentConversationTable.durableObjectId, conversationId)),
        eq(agentConversationTable.userId, session.userId)
      )
    );

  if (!conversation) return c.json({ error: "Conversation not found" }, 404);

  const [{ count }] = await db
    .select({ count: sql<number>`count(*)` })
    .from(agentMessageTable)
    .where(eq(agentMessageTable.conversationId, conversation.id));

  const totalMessages = Number(count);
  const totalPages = Math.ceil(totalMessages / pageSize);
  const hasMore = page < totalPages;

  const offset = Math.max(0, totalMessages - page * pageSize);
  const limit = Math.min(pageSize, Math.max(0, totalMessages - offset));

  const messages = await db
    .select()
    .from(agentMessageTable)
    .where(eq(agentMessageTable.conversationId, conversation.id))
    .orderBy(agentMessageTable.createdAt)
    .limit(limit)
    .offset(offset);

  return c.json({
    conversation,
    messages,
    pagination: { page, pageSize, totalMessages, totalPages, hasMore },
  });
});

const updateTitleSchema = z.object({ title: z.string().min(1).max(255) });

agentConversationApi.patch("/api/agent/conversations/:conversationId/title", async (c) => {
  const session = await requireSession(c);
  const conversationId = c.req.param("conversationId");
  const body = await c.req.json().catch(() => null);
  const parsed = updateTitleSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "Invalid input" }, 400);

  const db = requireDB(c.env);
  const [updated] = await db
    .update(agentConversationTable)
    .set({ title: parsed.data.title, updatedAt: new Date() })
    .where(and(eq(agentConversationTable.id, conversationId), eq(agentConversationTable.userId, session.userId)))
    .returning();

  if (!updated) return c.json({ error: "Conversation not found" }, 404);
  return c.json({ conversation: updated });
});

agentConversationApi.delete("/api/agent/conversations/:conversationId", async (c) => {
  const session = await requireSession(c);
  const conversationId = c.req.param("conversationId");
  const db = requireDB(c.env);

  await db
    .delete(agentConversationTable)
    .where(and(eq(agentConversationTable.id, conversationId), eq(agentConversationTable.userId, session.userId)));

  return c.json({ ok: true });
});

