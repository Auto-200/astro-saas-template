import { Hono } from "hono";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { createDB, userTable } from "@pkg/db";
import { HTTPException } from "hono/http-exception";
import { createId } from "@paralleldrive/cuid2";
import { deleteCookie } from "hono/cookie";

import type { Env } from "../../env";
import { requireSession } from "../lib/require-session";
import {
  deleteAllSessionsOfUser,
  deleteKVSession,
  getAllSessionIdsOfUser,
  getKVSession,
  SESSION_COOKIE_NAME,
  updateAllSessionsOfUser,
} from "../lib/session";
import { hashPassword, verifyPassword } from "../lib/password-hasher";
import { EMAIL_VERIFICATION_TOKEN_EXPIRATION_SECONDS } from "../consts";
import { putToken, getEmailVerificationTokenKey } from "../lib/token-store";
import { sendVerificationEmail } from "../lib/email";
import { getPreferredLocale } from "../../lib/i18n";

export const settingsApi = new Hono<{ Bindings: Env }>();

function requireDB(env: Env) {
  if (!env.DB) throw new Error("DB not configured");
  return createDB({ DB: env.DB });
}

function requireVerifiedEmail(session: Awaited<ReturnType<typeof requireSession>>) {
  if (!session.user.emailVerified) throw new HTTPException(403, { message: "Please verify your email first" });
  return session;
}

const updateProfileSchema = z.object({
  firstName: z.string().min(2).max(255),
  lastName: z.string().min(2).max(255),
});

settingsApi.patch("/api/settings/profile", async (c) => {
  const session = requireVerifiedEmail(await requireSession(c));
  const db = requireDB(c.env);

  const body = await c.req.json().catch(() => null);
  const parsed = updateProfileSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "Invalid input" }, 400);

  await db.update(userTable).set({ firstName: parsed.data.firstName, lastName: parsed.data.lastName }).where(eq(userTable.id, session.user.id));
  await updateAllSessionsOfUser({ env: c.env, userId: session.user.id });

  return c.json({ ok: true });
});

settingsApi.get("/api/settings/sessions", async (c) => {
  const session = requireVerifiedEmail(await requireSession(c));

  const sessionIds = await getAllSessionIdsOfUser({ env: c.env, userId: session.user.id });
  const sessions = await Promise.all(
    sessionIds.map(async ({ key, absoluteExpiration }) => {
      const sessionId = key.split(":")[2];
      if (!sessionId) return null;
      const data = await getKVSession({ env: c.env, sessionId, userId: session.user.id });
      if (!data) return null;
      return {
        id: sessionId,
        createdAt: data.createdAt ?? 0,
        expiresAt: data.expiresAt,
        isCurrentSession: sessionId === session.id,
        ip: data.ip ?? null,
        userAgent: data.userAgent ?? null,
        authenticationType: data.authenticationType ?? null,
        expiration: absoluteExpiration ? absoluteExpiration.getTime() : null,
      };
    })
  );

  const cleaned = sessions.filter(Boolean) as Array<{
    id: string;
    createdAt: number;
    expiresAt: number;
    isCurrentSession: boolean;
    ip: string | null;
    userAgent: string | null;
    authenticationType: string | null;
    expiration: number | null;
  }>;

  cleaned.sort((a, b) => b.createdAt - a.createdAt);
  return c.json({ sessions: cleaned });
});

settingsApi.delete("/api/settings/sessions/:sessionId", async (c) => {
  const session = requireVerifiedEmail(await requireSession(c));
  const sessionId = c.req.param("sessionId");

  if (!sessionId) return c.json({ error: "Missing sessionId" }, 400);
  if (sessionId === session.id) return c.json({ error: "Cannot revoke current session" }, 400);

  await deleteKVSession({ env: c.env, sessionId, userId: session.user.id });
  return c.json({ ok: true });
});

const changeEmailSchema = z.object({
  newEmail: z.string().email(),
  currentPassword: z.string().min(1).max(10_000),
});

settingsApi.post("/api/settings/change-email", async (c) => {
  if (!c.env.DB) return c.json({ error: "DB not configured" }, 500);
  const session = await requireSession(c);

  const body = await c.req.json().catch(() => null);
  const parsed = changeEmailSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "Invalid input" }, 400);

  const db = requireDB(c.env);
  const user = await db.query.userTable.findFirst({
    where: eq(userTable.id, session.user.id),
    columns: { id: true, email: true, passwordHash: true, firstName: true, lastName: true },
  });
  if (!user?.id) return c.json({ error: "User not found" }, 404);
  if (!user.passwordHash) return c.json({ error: "Password login is not enabled for this account" }, 400);

  const ok = await verifyPassword({ storedHash: user.passwordHash, passwordAttempt: parsed.data.currentPassword });
  if (!ok) return c.json({ error: "Invalid password" }, 403);

  const nextEmail = String(parsed.data.newEmail ?? "").trim().toLowerCase();
  const currentEmail = String(user.email ?? "").trim().toLowerCase();
  if (!nextEmail) return c.json({ error: "Invalid input" }, 400);
  if (currentEmail && nextEmail === currentEmail) return c.json({ error: "Email unchanged" }, 400);

  const existing = await db.query.userTable.findFirst({
    where: eq(userTable.email, nextEmail),
    columns: { id: true },
  });
  if (existing?.id && existing.id !== user.id) return c.json({ error: "Email already exists" }, 409);

  const token = createId();
  const expiresAt = new Date(Date.now() + EMAIL_VERIFICATION_TOKEN_EXPIRATION_SECONDS * 1000);

  await putToken({ env: c.env, key: getEmailVerificationTokenKey(token), userId: user.id, expiresAt, email: nextEmail });

  const preferredLocale = getPreferredLocale(c.req.raw);
  const username = user.firstName ?? user.email ?? nextEmail;
  await sendVerificationEmail({ env: c.env, email: nextEmail, token, username, locale: preferredLocale });

  return c.json({ ok: true });
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(10_000),
  newPassword: z.string().min(6).max(10_000),
});

settingsApi.post("/api/settings/change-password", async (c) => {
  if (!c.env.DB) return c.json({ error: "DB not configured" }, 500);
  const session = await requireSession(c);

  const body = await c.req.json().catch(() => null);
  const parsed = changePasswordSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "Invalid input" }, 400);

  const db = requireDB(c.env);
  const user = await db.query.userTable.findFirst({
    where: eq(userTable.id, session.user.id),
    columns: { id: true, passwordHash: true },
  });
  if (!user?.id) return c.json({ error: "User not found" }, 404);
  if (!user.passwordHash) return c.json({ error: "Password login is not enabled for this account" }, 400);

  const ok = await verifyPassword({ storedHash: user.passwordHash, passwordAttempt: parsed.data.currentPassword });
  if (!ok) return c.json({ error: "Invalid password" }, 403);

  const newHash = await hashPassword({ password: parsed.data.newPassword });
  await db.update(userTable).set({ passwordHash: newHash }).where(eq(userTable.id, user.id));

  // Revoke all other sessions (keep the current one signed in).
  const sessions = await getAllSessionIdsOfUser({ env: c.env, userId: user.id });
  for (const item of sessions) {
    const sessionId = item.key.split(":")[2];
    if (!sessionId) continue;
    if (sessionId === session.id) continue;
    await deleteKVSession({ env: c.env, sessionId, userId: user.id }).catch(() => {});
  }

  await updateAllSessionsOfUser({ env: c.env, userId: user.id }).catch(() => {});
  return c.json({ ok: true });
});

const deleteAccountSchema = z.object({
  currentPassword: z.string().min(1).max(10_000),
});

settingsApi.post("/api/settings/delete-account", async (c) => {
  if (!c.env.DB) return c.json({ error: "DB not configured" }, 500);
  const session = await requireSession(c);

  const body = await c.req.json().catch(() => null);
  const parsed = deleteAccountSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "Invalid input" }, 400);

  const db = requireDB(c.env);
  const user = await db.query.userTable.findFirst({
    where: eq(userTable.id, session.user.id),
    columns: { id: true, passwordHash: true, email: true },
  });
  if (!user?.id) return c.json({ error: "User not found" }, 404);
  if (!user.passwordHash) return c.json({ error: "Password login is not enabled for this account" }, 400);

  const ok = await verifyPassword({ storedHash: user.passwordHash, passwordAttempt: parsed.data.currentPassword });
  if (!ok) return c.json({ error: "Invalid password" }, 403);

  // Hard delete strategy (minimal, explicit cleanup to satisfy FK constraints).
  // Team rule: if the user is the only OWNER of a team, delete the whole team.
  const ownerTeams = await c.env.DB.prepare(
    `SELECT "teamId" FROM team_membership WHERE "userId" = ? AND "isSystemRole" = true AND "roleId" = 'owner' AND "isActive" = true`
  )
    .bind(user.id)
    .all()
    .then((r) => (r.results as Array<{ teamId: string }> | undefined) ?? [])
    .catch(() => []);

  const teamsToDelete: string[] = [];
  for (const row of ownerTeams) {
    const teamId = row.teamId;
    if (!teamId) continue;
    const otherOwners = await c.env.DB.prepare(
      `SELECT COUNT(1) AS c
       FROM team_membership
       WHERE "teamId" = ? AND "isSystemRole" = true AND "roleId" = 'owner' AND "isActive" = true AND "userId" <> ?`
    )
      .bind(teamId, user.id)
      .first()
      .then((r) => Number((r as any)?.c ?? 0))
      .catch(() => 0);
    if (otherOwners <= 0) teamsToDelete.push(teamId);
  }

  const deleteTeam = async (teamId: string) => {
    // Invitations/roles/memberships then team.
    await c.env.DB!.prepare(`DELETE FROM team_invitation WHERE "teamId" = ?`).bind(teamId).run();
    await c.env.DB!.prepare(`DELETE FROM team_role WHERE "teamId" = ?`).bind(teamId).run();
    await c.env.DB!.prepare(`DELETE FROM team_membership WHERE "teamId" = ?`).bind(teamId).run();
    await c.env.DB!.prepare(`DELETE FROM team WHERE "id" = ?`).bind(teamId).run();
  };

  for (const teamId of teamsToDelete) {
    await deleteTeam(teamId).catch(() => {});
  }

  // Delete blog content authored by the user (admin-only content).
  await c.env.DB.prepare(`DELETE FROM blog_translation WHERE "blogId" IN (SELECT "id" FROM blog WHERE "authorUserId" = ?)`)
    .bind(user.id)
    .run()
    .catch(() => {});
  await c.env.DB.prepare(`DELETE FROM blog_tag_relation WHERE "blogId" IN (SELECT "id" FROM blog WHERE "authorUserId" = ?)`)
    .bind(user.id)
    .run()
    .catch(() => {});
  await c.env.DB.prepare(`DELETE FROM blog WHERE "authorUserId" = ?`).bind(user.id).run().catch(() => {});

  // Clean up agent chats (should cascade, but do it explicitly).
  await c.env.DB.prepare(
    `DELETE FROM agent_message WHERE "conversationId" IN (SELECT "id" FROM agent_conversation WHERE "userId" = ?)`
  )
    .bind(user.id)
    .run()
    .catch(() => {});
  await c.env.DB.prepare(`DELETE FROM agent_conversation WHERE "userId" = ?`).bind(user.id).run().catch(() => {});

  await c.env.DB.prepare(`DELETE FROM ws_session_ticket WHERE "userId" = ?`).bind(user.id).run().catch(() => {});

  // Clean references in invitations/memberships that point to this user.
  await c.env.DB.prepare(`DELETE FROM team_invitation WHERE "invitedBy" = ? OR "acceptedBy" = ?`).bind(user.id, user.id).run().catch(() => {});
  await c.env.DB.prepare(`DELETE FROM team_membership WHERE "invitedBy" = ?`).bind(user.id).run().catch(() => {});

  // Delete user-owned rows.
  await c.env.DB.prepare(`DELETE FROM credit_transaction WHERE "userId" = ?`).bind(user.id).run().catch(() => {});
  await c.env.DB.prepare(`DELETE FROM purchased_item WHERE "userId" = ?`).bind(user.id).run().catch(() => {});
  await c.env.DB.prepare(`UPDATE email_template SET "updatedByUserId" = NULL WHERE "updatedByUserId" = ?`).bind(user.id).run().catch(() => {});
  await c.env.DB.prepare(`DELETE FROM team_membership WHERE "userId" = ?`).bind(user.id).run().catch(() => {});

  // Finally delete the user.
  await c.env.DB.prepare(`DELETE FROM "user" WHERE "id" = ?`).bind(user.id).run();

  // Revoke sessions + cookie.
  await deleteAllSessionsOfUser({ env: c.env, userId: user.id }).catch(() => {});
  deleteCookie(c, SESSION_COOKIE_NAME, { path: "/" });

  return c.json({ ok: true });
});
