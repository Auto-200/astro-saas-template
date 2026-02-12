import React, { useEffect, useState } from "react";
import { useT } from "../i18n/I18nProvider";

const THEME_COOKIE_NAME = "vite-ui-theme";
type ThemePreference = "light" | "dark" | "system";

function getCookieValue(name: string) {
  const parts = document.cookie.split(";").map((p) => p.trim());
  for (const p of parts) {
    const eqIndex = p.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = p.slice(0, eqIndex).trim();
    if (key !== name) continue;
    try {
      return decodeURIComponent(p.slice(eqIndex + 1).trim());
    } catch {
      return p.slice(eqIndex + 1).trim();
    }
  }
  return null;
}

function setCookie(name: string, value: string) {
  const maxAge = 60 * 60 * 24 * 365;
  const secure = location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAge}; SameSite=Lax${secure}`;
}

function resolvedTheme(theme: ThemePreference) {
  if (theme !== "system") return theme;
  return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function applyTheme(theme: ThemePreference) {
  const root = document.documentElement;
  root.classList.remove("light", "dark");
  if (theme === "light" || theme === "dark") root.classList.add(theme);

  const metaThemeColor = document.querySelector("meta[name='theme-color']");
  if (metaThemeColor) metaThemeColor.setAttribute("content", resolvedTheme(theme) === "dark" ? "#020817" : "#fff");
}

export default function ThemeSwitch() {
  const [theme, setTheme] = useState<ThemePreference>("system");
  const t = useT();

  useEffect(() => {
    const raw = (getCookieValue(THEME_COOKIE_NAME) ?? "system").toLowerCase();
    if (raw === "light" || raw === "dark" || raw === "system") setTheme(raw);
  }, []);

  useEffect(() => {
    applyTheme(theme);
    setCookie(THEME_COOKIE_NAME, theme);
  }, [theme]);

  return (
    <details className="relative">
      <summary
        className="relative inline-flex h-9 w-9 list-none items-center justify-center rounded-full border border-border bg-background text-foreground shadow-sm transition hover:bg-accent hover:text-accent-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:ring-offset-background"
        aria-label={t("common.theme.label")}
      >
        <svg
          className="h-5 w-5 rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2" />
          <path d="M12 20v2" />
          <path d="m4.93 4.93 1.41 1.41" />
          <path d="m17.66 17.66 1.41 1.41" />
          <path d="M2 12h2" />
          <path d="M20 12h2" />
          <path d="m6.34 17.66-1.41 1.41" />
          <path d="m19.07 4.93-1.41 1.41" />
        </svg>
        <svg
          className="absolute h-5 w-5 rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12 3a7 7 0 0 0 0 14 9 9 0 1 1 0-14Z" />
        </svg>
        <span className="sr-only">{t("common.theme.toggle")}</span>
      </summary>

      <div className="absolute right-0 z-50 mt-2 w-40 rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md">
        {(["light", "dark", "system"] as ThemePreference[]).map((value) => {
          const label =
            value === "light"
              ? t("common.theme.light")
              : value === "dark"
                ? t("common.theme.dark")
                : t("common.theme.system");
          return (
            <button
              key={value}
              type="button"
              className="flex w-full items-center rounded-sm px-2 py-1.5 text-sm hover:bg-accent hover:text-accent-foreground"
              onClick={(e) => {
                setTheme(value);
                const details = (e.currentTarget.closest("details") as HTMLDetailsElement | null) ?? null;
                if (details) details.open = false;
              }}
            >
              {label}
              <span className="ml-auto text-xs" aria-hidden="true" style={{ opacity: theme === value ? 1 : 0 }}>
                ✓
              </span>
            </button>
          );
        })}
      </div>
    </details>
  );
}
