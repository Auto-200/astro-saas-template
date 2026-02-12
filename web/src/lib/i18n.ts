import { LOCALE_COOKIE_NAME, defaultLocale, isLocale, type Locale, getLocaleFromPathname } from "@pkg/shared";

export { defaultLocale, isLocale, type Locale };
export { getLocaleFromPathname };

export function getLocaleFromCookieHeader(cookieHeader: string | null): Locale | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(";").map((p) => p.trim());
  for (const part of parts) {
    if (!part.startsWith(`${LOCALE_COOKIE_NAME}=`)) continue;
    const raw = part.slice(`${LOCALE_COOKIE_NAME}=`.length).trim().toLowerCase();
    if (isLocale(raw)) return raw;
  }
  return null;
}

export function getPreferredLocale(request: Request): Locale {
  const fromCookie = getLocaleFromCookieHeader(request.headers.get("cookie"));
  if (fromCookie) return fromCookie;
  return defaultLocale;
}

export function getLocaleFromPathnameOrDefault(pathname: string): Locale {
  const fromPath = getLocaleFromPathname(pathname);
  return fromPath ?? defaultLocale;
}
