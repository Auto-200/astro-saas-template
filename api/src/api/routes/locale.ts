import { Hono, type Context } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { z } from "zod";
import { eq } from "drizzle-orm";

import type { Env } from "../../env";
import { LOCALE_COOKIE_NAME, isLocale, locales, type Locale } from "@pkg/shared";
import { createDB, userTable } from "@pkg/db";
import { decodeSessionCookie, SESSION_COOKIE_NAME, updateKVSession, validateSessionToken } from "../lib/session";

export const localeApi = new Hono<{ Bindings: Env }>();

const LOCALE_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

function safeRedirectPath(value: string | undefined): string {
  if (!value) return "/";
  if (!value.startsWith("/")) return "/";
  if (value.startsWith("//")) return "/";
  if (value.includes("://")) return "/";
  return value;
}

async function maybeUpdateSessionLocale(c: Context<{ Bindings: Env }>, locale: Locale) {
  try {
    const cookie = getCookie(c, SESSION_COOKIE_NAME);
    if (!cookie) return;

    const decoded = decodeSessionCookie(cookie);
    if (!decoded) return;

    const session = await validateSessionToken({
      env: c.env,
      request: c.req.raw,
      token: decoded.token,
      userId: decoded.userId,
    }).catch(() => null);

    if (!session) return;

    await updateKVSession({
      env: c.env,
      sessionId: session.id,
      userId: session.userId,
      expiresAtOrUpdates: { locale },
    }).catch(() => {});

    // Best effort: also store the user's preferred locale in D1 for future analytics/marketing use.
    if (c.env.DB) {
      const db = createDB({ DB: c.env.DB });
      await db.update(userTable).set({ preferredLocale: locale, updatedAt: new Date() }).where(eq(userTable.id, session.userId)).catch(() => {});
    }
  } catch {
    // Best effort only. If it fails we still update the locale cookie.
  }
}

const localeSchema = z.object({
  locale: z.enum(locales),
  redirect: z.string().optional(),
});

localeApi.get("/api/locale", async (c) => {
  const queryLocale = String(c.req.query("locale") ?? "").trim().toLowerCase();
  if (!queryLocale || !isLocale(queryLocale)) return c.json({ error: "Invalid locale" }, 400);

  const locale = queryLocale as Locale;
  const redirect = safeRedirectPath(c.req.query("redirect"));

  const isHttps = new URL(c.req.url).protocol === "https:";
  setCookie(c, LOCALE_COOKIE_NAME, locale, {
    httpOnly: false,
    sameSite: "Lax",
    secure: isHttps,
    path: "/",
    maxAge: LOCALE_COOKIE_MAX_AGE_SECONDS,
  });

  await maybeUpdateSessionLocale(c, locale);

  // Redirect-based usage: /api/locale?locale=zh&redirect=/about
  if (c.req.query("redirect") !== undefined) {
    return c.redirect(redirect, 302);
  }

  return c.json({ ok: true, locale });
});

localeApi.post("/api/locale", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = localeSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "Invalid input" }, 400);

  const locale = parsed.data.locale;
  const redirect = safeRedirectPath(parsed.data.redirect);

  const isHttps = new URL(c.req.url).protocol === "https:";
  setCookie(c, LOCALE_COOKIE_NAME, locale, {
    httpOnly: false,
    sameSite: "Lax",
    secure: isHttps,
    path: "/",
    maxAge: LOCALE_COOKIE_MAX_AGE_SECONDS,
  });

  await maybeUpdateSessionLocale(c, locale);

  if (parsed.data.redirect) {
    return c.json({ ok: true, redirect });
  }

  return c.json({ ok: true, locale });
});
