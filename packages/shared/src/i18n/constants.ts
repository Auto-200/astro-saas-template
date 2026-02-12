export const locales = ["en", "zh", "ja"] as const;
export type Locale = (typeof locales)[number];

export const defaultLocale: Locale = "en";

export const localeNames: Record<Locale, string> = {
  en: "English",
  zh: "Chinese",
  ja: "Japanese",
};

export const LOCALE_COOKIE_NAME = "NEXT_LOCALE";

export function isLocale(value: string): value is Locale {
  return (locales as readonly string[]).includes(value);
}

export function getLocaleFromPathname(pathname: string): Locale | null {
  const match = pathname.toLowerCase().match(/^\/(zh|ja)(\/|$)/);
  if (!match) return null;
  const raw = match[1] ?? "";
  return isLocale(raw) ? raw : null;
}

export function stripLocalePrefix(pathname: string): string {
  const locale = getLocaleFromPathname(pathname);
  if (!locale) return pathname;
  const stripped = pathname.slice(`/${locale}`.length);
  return stripped ? stripped : "/";
}

export function buildLocalizedPath(params: { pathname: string; locale: Locale }): string {
  const normalized = params.pathname.startsWith("/") ? params.pathname : `/${params.pathname}`;
  const withoutLocale = stripLocalePrefix(normalized);
  if (params.locale === defaultLocale) {
    return withoutLocale;
  }
  return `/${params.locale}${withoutLocale === "/" ? "" : withoutLocale}`;
}

export function isMarketingPathname(pathname: string): boolean {
  const pathWithoutLocale = stripLocalePrefix(pathname);
  if (pathWithoutLocale === "/") return true;
  if (pathWithoutLocale === "/about") return true;
  if (pathWithoutLocale === "/contact") return true;
  if (pathWithoutLocale === "/blog") return true;
  if (pathWithoutLocale.startsWith("/blog/")) return true;
  if (pathWithoutLocale === "/terms") return true;
  if (pathWithoutLocale === "/privacy") return true;
  return false;
}
