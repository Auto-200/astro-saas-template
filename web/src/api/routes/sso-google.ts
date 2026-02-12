import { Hono } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { eq } from "drizzle-orm";
import { createRemoteJWKSet, jwtVerify } from "jose";

import type { Env } from "../../env";
import { createDB, userTable } from "@pkg/db";
import {
  GOOGLE_OAUTH_CODE_VERIFIER_COOKIE_NAME,
  GOOGLE_OAUTH_NONCE_COOKIE_NAME,
  GOOGLE_OAUTH_STATE_COOKIE_NAME,
} from "../consts";
import { isGoogleSSOEnabled, isProd } from "../lib/runtime-flags";
import { canSignUp } from "../lib/can-sign-up";
import { createAndStoreSession, encodeSessionCookie, getRequestIP, SESSION_COOKIE_NAME } from "../lib/session";
import { getPreferredLocale } from "../../lib/i18n";

type GoogleTokenResponse = {
  access_token?: string;
  expires_in?: number;
  refresh_token?: string;
  scope?: string;
  token_type?: string;
  id_token?: string;
  error?: string;
  error_description?: string;
};

type GoogleIdTokenClaims = {
  sub: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
  given_name?: string;
  family_name?: string;
  nonce?: string;
};

const googleJwks = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));
const googleIssuers = ["https://accounts.google.com", "accounts.google.com"];

function getSiteUrl(env: Env, req: Request) {
  return env.SITE_URL ?? new URL(req.url).origin;
}

function base64UrlEncode(bytes: Uint8Array) {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  const base64 = btoa(binary);
  return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function createRandomString(bytesLength: number) {
  const bytes = new Uint8Array(bytesLength);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

async function createCodeChallenge(codeVerifier: string) {
  const hashed = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(codeVerifier));
  return base64UrlEncode(new Uint8Array(hashed));
}

function getCookieOptions(env: Env, req: Request) {
  const isHttps = new URL(req.url).protocol === "https:";
  return {
    path: "/",
    httpOnly: true,
    secure: isProd(env) ? true : isHttps,
    sameSite: "Lax" as const,
    maxAge: 10 * 60,
  };
}

export const ssoGoogleApi = new Hono<{ Bindings: Env }>();

ssoGoogleApi.get("/api/auth/sso/google", async (c) => {
  if (!isGoogleSSOEnabled(c.env)) {
    return c.redirect("/", 307);
  }

  // If already logged in, go straight to dashboard.
  const sessionCookie = getCookie(c, SESSION_COOKIE_NAME);
  if (sessionCookie) {
    return c.redirect("/dashboard", 307);
  }

  const state = createRandomString(32);
  const codeVerifier = createRandomString(32);
  const codeChallenge = await createCodeChallenge(codeVerifier);
  const nonce = createRandomString(32);

  const redirectUri = new URL("/api/auth/sso/google/callback", getSiteUrl(c.env, c.req.raw)).toString();

  const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authUrl.searchParams.set("client_id", c.env.GOOGLE_CLIENT_ID ?? "");
  authUrl.searchParams.set("redirect_uri", redirectUri);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("scope", "openid profile email");
  authUrl.searchParams.set("state", state);
  authUrl.searchParams.set("nonce", nonce);
  authUrl.searchParams.set("code_challenge", codeChallenge);
  authUrl.searchParams.set("code_challenge_method", "S256");

  const cookieOptions = getCookieOptions(c.env, c.req.raw);
  setCookie(c, GOOGLE_OAUTH_STATE_COOKIE_NAME, state, cookieOptions);
  setCookie(c, GOOGLE_OAUTH_CODE_VERIFIER_COOKIE_NAME, codeVerifier, cookieOptions);
  setCookie(c, GOOGLE_OAUTH_NONCE_COOKIE_NAME, nonce, cookieOptions);

  return c.redirect(authUrl.toString(), 307);
});

ssoGoogleApi.get("/api/auth/sso/google/callback", async (c) => {
  if (!c.env.DB) return c.json({ error: "DB not configured" }, 500);
  if (!isGoogleSSOEnabled(c.env)) return c.redirect("/", 307);

  const code = c.req.query("code");
  const state = c.req.query("state");
  if (!code || !state) return c.redirect("/sign-in", 307);

  const cookieState = getCookie(c, GOOGLE_OAUTH_STATE_COOKIE_NAME);
  const cookieCodeVerifier = getCookie(c, GOOGLE_OAUTH_CODE_VERIFIER_COOKIE_NAME);
  const cookieNonce = getCookie(c, GOOGLE_OAUTH_NONCE_COOKIE_NAME);
  if (!cookieState || !cookieCodeVerifier || !cookieNonce) return c.redirect("/sign-in", 307);
  if (state !== cookieState) return c.redirect("/sign-in", 307);

  const redirectUri = new URL("/api/auth/sso/google/callback", getSiteUrl(c.env, c.req.raw)).toString();

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: c.env.GOOGLE_CLIENT_ID ?? "",
      client_secret: c.env.GOOGLE_CLIENT_SECRET ?? "",
      code,
      code_verifier: cookieCodeVerifier,
      grant_type: "authorization_code",
      redirect_uri: redirectUri,
    }),
  });

  const tokenData = (await tokenRes.json().catch(() => null)) as GoogleTokenResponse | null;
  if (!tokenRes.ok || !tokenData?.id_token) {
    console.error("[sso] google token exchange failed:", tokenRes.status, tokenData?.error, tokenData?.error_description);
    return c.redirect("/sign-in", 307);
  }

  let claims: GoogleIdTokenClaims;
  try {
    const clientId = c.env.GOOGLE_CLIENT_ID ?? "";
    if (!clientId) throw new Error("Missing GOOGLE_CLIENT_ID");

    const verified = await jwtVerify<GoogleIdTokenClaims>(tokenData.id_token, googleJwks, {
      issuer: googleIssuers,
      audience: clientId,
    });

    claims = verified.payload;

    // Prevent login CSRF / token injection (OIDC best practice).
    if (claims.nonce !== cookieNonce) {
      throw new Error("Invalid nonce");
    }
  } catch (error) {
    console.error("[sso] google id_token verification failed:", error);
    return c.redirect("/sign-in", 307);
  }

  const googleAccountId = claims.sub;
  const email = claims.email ?? "";
  const avatarUrl = claims.picture ?? null;
  const preferredLocale = getPreferredLocale(c.req.raw);

  try {
    await canSignUp({ env: c.env, email, skipDisposableEmailCheck: true });
  } catch (error) {
    console.error("[sso] signup not allowed:", error);
    return c.redirect("/sign-in", 307);
  }

  const db = createDB({ DB: c.env.DB });

  // 1) Existing linked user
  const existingByGoogle = await db.query.userTable.findFirst({
    where: eq(userTable.googleAccountId, googleAccountId),
    columns: { id: true },
  });

  let userId: string | null = existingByGoogle?.id ?? null;

  if (!userId && email) {
    // 2) Existing email user: link account
    const existingByEmail = await db.query.userTable.findFirst({
      where: eq(userTable.email, email),
      columns: { id: true, avatar: true, emailVerified: true },
    });

    if (existingByEmail?.id) {
      await db
        .update(userTable)
        .set({
          googleAccountId,
          avatar: existingByEmail.avatar || avatarUrl,
          emailVerified: existingByEmail.emailVerified || (claims.email_verified ? new Date() : null),
          preferredLocale,
        })
        .where(eq(userTable.id, existingByEmail.id));
      userId = existingByEmail.id;
    }
  }

  if (!userId) {
    // 3) New user
    const [created] = await db
      .insert(userTable)
      .values({
        googleAccountId,
        firstName: claims.given_name || claims.name || null,
        lastName: claims.family_name || null,
        avatar: avatarUrl,
        email: email || null,
        emailVerified: claims.email_verified ? new Date() : null,
        signUpIpAddress: getRequestIP(c.req.raw),
        preferredLocale,
      })
      .returning({ id: userTable.id });
    userId = created?.id ?? null;
  }

  if (!userId) return c.redirect("/sign-in", 307);

  // Store the user's preferred locale (useful for future email/templates, analytics, etc.)
  await db.update(userTable).set({ preferredLocale, updatedAt: new Date() }).where(eq(userTable.id, userId)).catch(() => {});

  const { token, expiresAt } = await createAndStoreSession({
    env: c.env,
    request: c.req.raw,
    userId,
    authenticationType: "google-oauth",
  });

  const isHttps = new URL(c.req.url).protocol === "https:";
  setCookie(c, SESSION_COOKIE_NAME, encodeSessionCookie(userId, token), {
    httpOnly: true,
    sameSite: "Lax",
    secure: isHttps,
    path: "/",
    expires: expiresAt,
  });

  // Clean up OAuth cookies to prevent accidental reuse.
  deleteCookie(c, GOOGLE_OAUTH_STATE_COOKIE_NAME, { path: "/" });
  deleteCookie(c, GOOGLE_OAUTH_CODE_VERIFIER_COOKIE_NAME, { path: "/" });
  deleteCookie(c, GOOGLE_OAUTH_NONCE_COOKIE_NAME, { path: "/" });

  return c.redirect("/dashboard", 307);
});
