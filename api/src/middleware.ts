import { defineMiddleware } from "astro/middleware";
import { api } from "./api/app";
import { getEnvFromAstroLocals } from "./lib/astro-env";
import { getLocaleFromCookieHeader, getLocaleFromPathname, type Locale } from "./lib/i18n";
import { getUserFromRequest } from "./lib/auth";
import { LOCALE_COOKIE_NAME, buildLocalizedPath, defaultLocale, isMarketingPathname, stripLocalePrefix } from "@pkg/shared";

const LOCALE_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

function attachLocaleCookie(response: Response, locale: Locale) {
  // Astro may hand us a Response with immutable headers (undici), so always clone.
  const headers = new Headers(response.headers);
  headers.append(
    "set-cookie",
    `${LOCALE_COOKIE_NAME}=${locale}; Path=/; Max-Age=${LOCALE_COOKIE_MAX_AGE_SECONDS}; SameSite=Lax`
  );
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

// Make `/api/*` work during `astro dev` (no build) by routing requests to the Hono API.
export const onRequest = defineMiddleware(async (context, next) => {
  const { pathname } = context.url;
  if (pathname.startsWith("/api/") || pathname.startsWith("/media/")) {
    const env = getEnvFromAstroLocals(context.locals);
    return api.fetch(context.request, env);
  }

  const accept = context.request.headers.get("accept") ?? "";
  const isHtmlNav = context.request.method === "GET" && accept.includes("text/html");

  // Auth guards must run in middleware (before Astro starts streaming the HTML),
  // otherwise `Astro.redirect()` inside pages/components can throw ResponseSentError in dev.
  if (isHtmlNav) {
    const needsAuth =
      pathname.startsWith("/dashboard") ||
      pathname.startsWith("/settings") ||
      pathname.startsWith("/chat") ||
      pathname.startsWith("/admin") ||
      pathname === "/team-invite";

    if (needsAuth) {
      const env = getEnvFromAstroLocals(context.locals);
      const user = await getUserFromRequest({ env, request: context.request });
      if (!user) {
        const to = `/sign-in?redirect=${encodeURIComponent(pathname + context.url.search)}`;
        return Response.redirect(new URL(to, context.url).toString(), 302);
      }

      if (pathname.startsWith("/admin") && user.session.user.role !== "admin") {
        return Response.redirect(new URL("/dashboard", context.url).toString(), 302);
      }
    }
  }

  const cookieLocale = getLocaleFromCookieHeader(context.request.headers.get("cookie"));
  const pathLocale = getLocaleFromPathname(pathname);

  // Normalize default-locale URLs: `/en/*` should become `/*`.
  if (pathname === "/en" || pathname.startsWith("/en/")) {
    const target = new URL(context.url.toString());
    target.pathname = pathname === "/en" ? "/" : pathname.slice("/en".length);
    const res = Response.redirect(target.toString(), 302);
    return attachLocaleCookie(res, defaultLocale);
  }

  // Marketing pages:
  // - default locale stays without prefix
  // - non-default locales use `/<locale>/...`
  if (isHtmlNav && isMarketingPathname(pathname) && !pathLocale) {
    // If user has a non-default preference (stored in cookie), redirect to that locale.
    if (cookieLocale && cookieLocale !== defaultLocale) {
      const to = buildLocalizedPath({ pathname, locale: cookieLocale });
      const target = new URL(context.url.toString());
      target.pathname = to;
      const res = Response.redirect(target.toString(), 302);
      return attachLocaleCookie(res, cookieLocale);
    }
  }

  // Non-marketing pages never use a locale prefix (dashboard/auth/settings/admin/chat).
  if (isHtmlNav && pathLocale && !isMarketingPathname(pathname)) {
    const target = new URL(context.url.toString());
    target.pathname = stripLocalePrefix(pathname);
    const res = Response.redirect(target.toString(), 302);
    return attachLocaleCookie(res, pathLocale);
  }

  const response = await next();

  // Persist locale when user is browsing SEO routes like `/zh/...`.
  if (pathLocale && pathLocale !== cookieLocale) {
    return attachLocaleCookie(response, pathLocale);
  }

  return response;
});
