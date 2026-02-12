import type { Env } from "../../env";

export function isProd(env: Env) {
  return env.APP_ENV === "production" || env.NODE_ENV === "production";
}

export function getTurnstileSiteKey(env: Env) {
  return env.TURNSTILE_SITE_KEY ?? env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";
}

export function isTurnstileEnabled(env: Env) {
  // Match reference behavior: enabled only in production and only when both keys exist.
  return isProd(env) && Boolean(env.TURNSTILE_SECRET_KEY) && Boolean(getTurnstileSiteKey(env));
}

export function isGoogleSSOEnabled(env: Env) {
  return Boolean(env.GOOGLE_CLIENT_ID) && Boolean(env.GOOGLE_CLIENT_SECRET);
}
