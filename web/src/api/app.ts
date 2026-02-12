import { Hono } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { createDB, userTable, wsSessionTicketTable } from "@pkg/db";
import { createId } from "@paralleldrive/cuid2";

import type { Env } from "../env";
import { hashPassword, verifyPassword } from "./lib/password-hasher";
import {
  SESSION_COOKIE_NAME,
  createAndStoreSession,
  decodeSessionCookie,
  encodeSessionCookie,
  validateSessionToken,
  deleteAllSessionsOfUser,
  updateAllSessionsOfUser,
} from "./lib/session";
import { teamsApi } from "./routes/teams";
import { billingApi } from "./routes/billing";
import { adminBlogApi } from "./routes/admin-blog";
import { adminMediaApi } from "./routes/admin-media";
import { adminUsersApi } from "./routes/admin-users";
import { adminStatsApi } from "./routes/admin-stats";
import { adminSeoApi } from "./routes/admin-seo";
import { adminEmailTemplatesApi } from "./routes/admin-email-templates";
import { marketplaceApi } from "./routes/marketplace";
import { settingsApi } from "./routes/settings";
import { localeApi } from "./routes/locale";
import { mediaApi } from "./routes/media";
import { ssoGoogleApi } from "./routes/sso-google";
import { agentConversationApi } from "./routes/agent-conversations";
import { EMAIL_VERIFICATION_TOKEN_EXPIRATION_SECONDS, PASSWORD_RESET_TOKEN_EXPIRATION_SECONDS } from "./consts";
import { deleteToken, getEmailVerificationTokenKey, getPasswordResetTokenKey, getToken, putToken } from "./lib/token-store";
import { sendResetPasswordEmail, sendVerificationEmail } from "./lib/email";
import { validateTurnstileToken } from "./lib/validate-turnstile";
import { canSignUp } from "./lib/can-sign-up";
import { isTurnstileEnabled, getTurnstileSiteKey, isGoogleSSOEnabled } from "./lib/runtime-flags";
import { checkRateLimit } from "./lib/rate-limit";
import { getPreferredLocale } from "../lib/i18n";

export const api = new Hono<{ Bindings: Env }>();

api.route("/", teamsApi);
api.route("/", billingApi);
api.route("/", adminBlogApi);
api.route("/", adminMediaApi);
api.route("/", adminUsersApi);
api.route("/", adminStatsApi);
api.route("/", adminSeoApi);
api.route("/", adminEmailTemplatesApi);
api.route("/", marketplaceApi);
api.route("/", settingsApi);
api.route("/", localeApi);
api.route("/", ssoGoogleApi);
api.route("/", mediaApi);
api.route("/", agentConversationApi);

api.get("/api/health", (c) => {
  return c.json({
    ok: true,
    bindings: {
      kv: !!c.env.KV,
      db: !!c.env.DB,
      do: !!c.env.AGENT_CONVERSATION_WS,
    },
  });
});

const devPromoteAdminSchema = z
  .object({
    userId: z.string().optional(),
    email: z.string().email().optional(),
  })
  .refine((v) => Boolean(v.userId || v.email), { message: "userId or email is required" });

// Dev-only helper to promote a user to admin for local testing.
// Must never work in production.
api.post("/api/dev/promote-admin", async (c) => {
  if (c.env.APP_ENV !== "development") return c.json({ error: "Not found" }, 404);
  if (!c.env.DB) return c.json({ error: "DB not configured" }, 500);

  const token = c.req.header("x-dev-admin-token") ?? "";
  if (!c.env.DEV_ADMIN_TOKEN || token !== c.env.DEV_ADMIN_TOKEN) {
    return c.json({ error: "Forbidden" }, 403);
  }

  const body = await c.req.json().catch(() => null);
  const parsed = devPromoteAdminSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "Invalid input" }, 400);

  const db = createDB({ DB: c.env.DB });
  const where = parsed.data.userId ? eq(userTable.id, parsed.data.userId) : eq(userTable.email, parsed.data.email ?? "");

  const user = await db.query.userTable.findFirst({ where, columns: { id: true } });
  if (!user?.id) return c.json({ error: "User not found" }, 404);

  await db.update(userTable).set({ role: "admin" }).where(eq(userTable.id, user.id));
  await updateAllSessionsOfUser({ env: c.env, userId: user.id }).catch(() => {});

  return c.json({ ok: true, userId: user.id });
});

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  firstName: z.string().optional(),
  lastName: z.string().optional(),
  captchaToken: z.string().optional(),
});

api.post("/api/auth/register", async (c) => {
  if (!c.env.DB) return c.json({ error: "DB not configured" }, 500);
  const rl = await checkRateLimit({ env: c.env, request: c.req.raw, key: "auth:register", limit: 10, windowSeconds: 60 });
  if (!rl.ok) {
    return new Response(JSON.stringify({ error: "Too many requests" }), {
      status: 429,
      headers: { "content-type": "application/json", "retry-after": String(rl.retryAfterSeconds) },
    });
  }
  const db = createDB({ DB: c.env.DB });

  const body = await c.req.json().catch(() => null);
  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "Invalid input" }, 400);

  const { email, password, firstName, lastName, captchaToken } = parsed.data;

  if (isTurnstileEnabled(c.env)) {
    if (!captchaToken) return c.json({ error: "Please complete the captcha" }, 400);
    const ok = await validateTurnstileToken({ env: c.env, token: captchaToken });
    if (!ok) return c.json({ error: "Please complete the captcha" }, 400);
  }

  try {
    await canSignUp({ env: c.env, email });
  } catch (error) {
    return c.json({ error: error instanceof Error ? error.message : "Unable to verify email address" }, 412);
  }

  const existing = await db.query.userTable.findFirst({
    where: eq(userTable.email, email),
    columns: { id: true },
  });
  if (existing) return c.json({ error: "Email already exists" }, 409);

  const passwordHash = await hashPassword({ password });
  const userId = `usr_${createId()}`;
  const preferredLocale = getPreferredLocale(c.req.raw);
  await db.insert(userTable).values({
    id: userId,
    email,
    passwordHash,
    firstName: firstName ?? null,
    lastName: lastName ?? null,
    preferredLocale,
  });

  try {
    // Create session + send verification email (reference behavior: in dev we print the url to console).
    const { token, expiresAt } = await createAndStoreSession({
      env: c.env,
      request: c.req.raw,
      userId,
      authenticationType: "password",
    });

    const verificationToken = createId();
    const verifyExpiresAt = new Date(Date.now() + EMAIL_VERIFICATION_TOKEN_EXPIRATION_SECONDS * 1000);
    await putToken({ env: c.env, key: getEmailVerificationTokenKey(verificationToken), userId, expiresAt: verifyExpiresAt });
    await sendVerificationEmail({
      env: c.env,
      email,
      token: verificationToken,
      username: firstName ?? email,
      locale: preferredLocale,
    });

    // Set session cookie last (so if something above fails we don't login the user).
    const isHttps = new URL(c.req.url).protocol === "https:";
    setCookie(c, SESSION_COOKIE_NAME, encodeSessionCookie(userId, token), {
      httpOnly: true,
      sameSite: "Lax",
      secure: isHttps,
      path: "/",
      expires: expiresAt,
    });
  } catch (error) {
    console.error("[auth] signup failed:", error);
    return c.json({ error: "Failed to sign up" }, 500);
  }

  return c.json({ ok: true });
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  captchaToken: z.string().optional(),
});

api.post("/api/auth/login", async (c) => {
  if (!c.env.DB) return c.json({ error: "DB not configured" }, 500);
  const rl = await checkRateLimit({ env: c.env, request: c.req.raw, key: "auth:login", limit: 20, windowSeconds: 60 });
  if (!rl.ok) {
    return new Response(JSON.stringify({ error: "Too many requests" }), {
      status: 429,
      headers: { "content-type": "application/json", "retry-after": String(rl.retryAfterSeconds) },
    });
  }
  const db = createDB({ DB: c.env.DB });

  const body = await c.req.json().catch(() => null);
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "Invalid input" }, 400);

  if (isTurnstileEnabled(c.env)) {
    if (!parsed.data.captchaToken) return c.json({ error: "Please complete the captcha" }, 400);
    const ok = await validateTurnstileToken({ env: c.env, token: parsed.data.captchaToken });
    if (!ok) return c.json({ error: "Please complete the captcha" }, 400);
  }

  const user = await db.query.userTable.findFirst({
    where: eq(userTable.email, parsed.data.email),
    columns: { id: true, passwordHash: true },
  });
  if (!user?.id || !user.passwordHash) return c.json({ error: "Invalid email or password" }, 401);

  const ok = await verifyPassword({ storedHash: user.passwordHash, passwordAttempt: parsed.data.password });
  if (!ok) return c.json({ error: "Invalid email or password" }, 401);

  // Store the user's preferred locale (useful for future email/templates, analytics, etc.)
  const preferredLocale = getPreferredLocale(c.req.raw);
  await db.update(userTable).set({ preferredLocale, updatedAt: new Date() }).where(eq(userTable.id, user.id)).catch(() => {});

  const { token, expiresAt } = await createAndStoreSession({
    env: c.env,
    request: c.req.raw,
    userId: user.id,
    authenticationType: "password",
  });
  const isHttps = new URL(c.req.url).protocol === "https:";
  setCookie(c, SESSION_COOKIE_NAME, encodeSessionCookie(user.id, token), {
    httpOnly: true,
    sameSite: "Lax",
    secure: isHttps,
    path: "/",
    expires: expiresAt,
  });

  return c.json({ ok: true });
});

api.post("/api/auth/logout", async (c) => {
  const cookie = getCookie(c, SESSION_COOKIE_NAME);
  if (cookie) {
    const decoded = decodeSessionCookie(cookie);
    if (decoded) {
      const session = await validateSessionToken({ env: c.env, request: c.req.raw, token: decoded.token, userId: decoded.userId }).catch(() => null);
      if (session && c.env.KV) {
        await c.env.KV.delete(`session:${decoded.userId}:${session.id}`).catch(() => {});
      }
    }
  }

  deleteCookie(c, SESSION_COOKIE_NAME, { path: "/" });
  return c.json({ ok: true });
});

api.get("/api/auth/verify-email", async (c) => {
  if (!c.env.DB) return c.json({ error: "DB not configured" }, 500);
  const rl = await checkRateLimit({ env: c.env, request: c.req.raw, key: "auth:verify-email", limit: 30, windowSeconds: 60 });
  if (!rl.ok) {
    return new Response(JSON.stringify({ error: "Too many requests" }), {
      status: 429,
      headers: { "content-type": "application/json", "retry-after": String(rl.retryAfterSeconds) },
    });
  }

  const token = c.req.query("token");
  if (!token) return c.json({ error: "Missing token" }, 400);

  const key = getEmailVerificationTokenKey(token);
  const stored = await getToken({ env: c.env, key }).catch(() => null);
  if (!stored) return c.json({ error: "Invalid or expired token" }, 400);

  const expiresAt = new Date(stored.expiresAt);
  if (Date.now() > expiresAt.getTime()) {
    await deleteToken({ env: c.env, key }).catch(() => {});
    return c.json({ error: "Token expired" }, 400);
  }

  const db = createDB({ DB: c.env.DB });
  if (stored.email) {
    const nextEmail = String(stored.email ?? "").trim().toLowerCase();
    if (!nextEmail) return c.json({ error: "Invalid token" }, 400);

    const existing = await db.query.userTable.findFirst({
      where: eq(userTable.email, nextEmail),
      columns: { id: true },
    });
    if (existing?.id && existing.id !== stored.userId) {
      await deleteToken({ env: c.env, key }).catch(() => {});
      return c.json({ error: "Email already exists" }, 409);
    }

    await db.update(userTable).set({ email: nextEmail, emailVerified: new Date() }).where(eq(userTable.id, stored.userId));
  } else {
    await db.update(userTable).set({ emailVerified: new Date() }).where(eq(userTable.id, stored.userId));
  }
  await deleteToken({ env: c.env, key }).catch(() => {});
  await updateAllSessionsOfUser({ env: c.env, userId: stored.userId }).catch(() => {});

  return c.redirect("/dashboard");
});

api.post("/api/auth/resend-verification", async (c) => {
  if (!c.env.DB) return c.json({ error: "DB not configured" }, 500);
  const rl = await checkRateLimit({ env: c.env, request: c.req.raw, key: "auth:resend-verification", limit: 5, windowSeconds: 60 });
  if (!rl.ok) {
    return new Response(JSON.stringify({ error: "Too many requests" }), {
      status: 429,
      headers: { "content-type": "application/json", "retry-after": String(rl.retryAfterSeconds) },
    });
  }

  const cookie = getCookie(c, SESSION_COOKIE_NAME);
  if (!cookie) return c.json({ error: "Unauthorized" }, 401);
  const decoded = decodeSessionCookie(cookie);
  if (!decoded) return c.json({ error: "Unauthorized" }, 401);
  const session = await validateSessionToken({ env: c.env, request: c.req.raw, token: decoded.token, userId: decoded.userId }).catch(() => null);
  if (!session) return c.json({ error: "Unauthorized" }, 401);

  const db = createDB({ DB: c.env.DB });
  const user = await db.query.userTable.findFirst({ where: eq(userTable.id, session.userId) });
  if (!user?.email) return c.json({ error: "User not found" }, 404);
  if (user.emailVerified) return c.json({ ok: true, alreadyVerified: true });

  const verificationToken = createId();
  const verifyExpiresAt = new Date(Date.now() + EMAIL_VERIFICATION_TOKEN_EXPIRATION_SECONDS * 1000);
  await putToken({ env: c.env, key: getEmailVerificationTokenKey(verificationToken), userId: user.id, expiresAt: verifyExpiresAt });
  const preferredLocale = getPreferredLocale(c.req.raw);
  await sendVerificationEmail({
    env: c.env,
    email: user.email,
    token: verificationToken,
    username: user.firstName ?? user.email,
    locale: preferredLocale,
  });

  return c.json({ ok: true });
});

const forgotPasswordSchema = z.object({ email: z.string().email() });

api.post("/api/auth/forgot-password", async (c) => {
  if (!c.env.DB) return c.json({ error: "DB not configured" }, 500);
  const rl = await checkRateLimit({ env: c.env, request: c.req.raw, key: "auth:forgot-password", limit: 10, windowSeconds: 60 });
  if (!rl.ok) {
    return new Response(JSON.stringify({ error: "Too many requests" }), {
      status: 429,
      headers: { "content-type": "application/json", "retry-after": String(rl.retryAfterSeconds) },
    });
  }
  const body = await c.req.json().catch(() => null);
  const parsed = forgotPasswordSchema.extend({ captchaToken: z.string().optional() }).safeParse(body);
  if (!parsed.success) return c.json({ error: "Invalid input" }, 400);

  const db = createDB({ DB: c.env.DB });
  if (isTurnstileEnabled(c.env)) {
    if (!parsed.data.captchaToken) return c.json({ error: "Please complete the captcha" }, 400);
    const ok = await validateTurnstileToken({ env: c.env, token: parsed.data.captchaToken });
    if (!ok) return c.json({ error: "Please complete the captcha" }, 400);
  }

  const user = await db.query.userTable.findFirst({ where: eq(userTable.email, parsed.data.email) });
  if (!user?.email) {
    // Don't reveal whether the email exists.
    return c.json({ ok: true });
  }

  try {
    const resetToken = createId();
    const resetExpiresAt = new Date(Date.now() + PASSWORD_RESET_TOKEN_EXPIRATION_SECONDS * 1000);
    await putToken({ env: c.env, key: getPasswordResetTokenKey(resetToken), userId: user.id, expiresAt: resetExpiresAt });
    const preferredLocale = getPreferredLocale(c.req.raw);
    await sendResetPasswordEmail({
      env: c.env,
      email: user.email,
      token: resetToken,
      username: user.firstName ?? user.email,
      locale: preferredLocale,
    });
  } catch (error) {
    console.error("[auth] failed to send reset password email:", error);
  }

  return c.json({ ok: true });
});

// Small runtime config endpoint (used by auth pages)
api.get("/api/config", (c) => {
  return c.json({
    isTurnstileEnabled: isTurnstileEnabled(c.env),
    turnstileSiteKey: getTurnstileSiteKey(c.env) || null,
    isGoogleSSOEnabled: isGoogleSSOEnabled(c.env),
  });
});

const resetPasswordSchema = z.object({ token: z.string().min(1), password: z.string().min(6) });

api.post("/api/auth/reset-password", async (c) => {
  if (!c.env.DB) return c.json({ error: "DB not configured" }, 500);
  const rl = await checkRateLimit({ env: c.env, request: c.req.raw, key: "auth:reset-password", limit: 10, windowSeconds: 60 });
  if (!rl.ok) {
    return new Response(JSON.stringify({ error: "Too many requests" }), {
      status: 429,
      headers: { "content-type": "application/json", "retry-after": String(rl.retryAfterSeconds) },
    });
  }
  const body = await c.req.json().catch(() => null);
  const parsed = resetPasswordSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "Invalid input" }, 400);

  const key = getPasswordResetTokenKey(parsed.data.token);
  const stored = await getToken({ env: c.env, key }).catch(() => null);
  if (!stored) return c.json({ error: "Invalid or expired token" }, 400);

  const expiresAt = new Date(stored.expiresAt);
  if (Date.now() > expiresAt.getTime()) {
    await deleteToken({ env: c.env, key }).catch(() => {});
    return c.json({ error: "Token expired" }, 400);
  }

  const db = createDB({ DB: c.env.DB });
  const passwordHash = await hashPassword({ password: parsed.data.password });
  await db.update(userTable).set({ passwordHash }).where(eq(userTable.id, stored.userId));
  await deleteToken({ env: c.env, key }).catch(() => {});

  // Invalidate all sessions for safety
  await deleteAllSessionsOfUser({ env: c.env, userId: stored.userId }).catch(() => {});

  return c.json({ ok: true });
});

api.get("/api/me", async (c) => {
  const cookie = getCookie(c, SESSION_COOKIE_NAME);
  if (!cookie) return c.json({ user: null });

  const decoded = decodeSessionCookie(cookie);
  if (!decoded) return c.json({ user: null });

  const session = await validateSessionToken({ env: c.env, request: c.req.raw, token: decoded.token, userId: decoded.userId }).catch(() => null);
  if (!session) return c.json({ user: null });
  return c.json({ user: session.user });
});

api.get("/api/session", async (c) => {
  const cookie = getCookie(c, SESSION_COOKIE_NAME);
  if (!cookie) return c.json({ session: null });

  const decoded = decodeSessionCookie(cookie);
  if (!decoded) return c.json({ session: null });

  const session = await validateSessionToken({
    env: c.env,
    request: c.req.raw,
    token: decoded.token,
    userId: decoded.userId,
  }).catch(() => null);

  return c.json({ session: session ?? null });
});

// Compatibility with reference template (session + config, short private cache)
api.get("/api/get-session", async (c) => {
  const cookie = getCookie(c, SESSION_COOKIE_NAME);
  let session = null;

  if (cookie) {
    const decoded = decodeSessionCookie(cookie);
    if (decoded) {
      session = await validateSessionToken({
        env: c.env,
        request: c.req.raw,
        token: decoded.token,
        userId: decoded.userId,
      }).catch(() => null);
    }
  }

  const body = JSON.stringify({
    session: session ?? null,
    config: {
      isTurnstileEnabled: isTurnstileEnabled(c.env),
      turnstileSiteKey: getTurnstileSiteKey(c.env) || null,
      isGoogleSSOEnabled: isGoogleSSOEnabled(c.env),
    },
  });

  return new Response(body, {
    status: 200,
    headers: {
      "content-type": "application/json",
      "cache-control": "private, max-age=30, stale-while-revalidate=60",
    },
  });
});

api.post("/api/agent/ws/session", async (c) => {
  const cookie = getCookie(c, SESSION_COOKIE_NAME);
  if (!cookie) return c.json({ error: "Unauthorized" }, 401);

  const decoded = decodeSessionCookie(cookie);
  if (!decoded) return c.json({ error: "Unauthorized" }, 401);

  const session = await validateSessionToken({ env: c.env, request: c.req.raw, token: decoded.token, userId: decoded.userId }).catch(() => null);
  if (!session) return c.json({ error: "Unauthorized" }, 401);

  if (!c.env.AGENT_CONVERSATION_WS) {
    return c.json(
      {
        error:
          "Chat WebSocket is not available in this dev server. Please run `pnpm dev` (the WS-enabled dev mode) to enable Durable Objects / WebSocket.",
      },
      503
    );
  }

  if (!c.env.KV) return c.json({ error: "KV not configured" }, 500);

  const sessionId = crypto.randomUUID();
  const key = `ws-session:${sessionId}`;
  await c.env.KV.put(key, JSON.stringify({ userId: decoded.userId, createdAt: Date.now() }), { expirationTtl: 3600 });

  if (c.env.DB) {
    try {
      const db = createDB({ DB: c.env.DB });
      const now = Date.now();
      await db.insert(wsSessionTicketTable).values({
        sessionId,
        userId: decoded.userId,
        createdAt: new Date(now),
        expiresAt: new Date(now + 3600 * 1000),
      });
    } catch (error) {
      console.warn("[WS Session] Failed to store ticket in D1:", error);
    }
  }

  return c.json({ sessionId });
});
