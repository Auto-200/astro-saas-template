import React, { useState } from "react";
import { locales, type Locale } from "@pkg/shared";
import { useLocale, useT } from "./I18nProvider";

export function LocaleSwitch() {
  const current = useLocale();
  const t = useT();
  const [isSaving, setIsSaving] = useState(false);

  return (
    <details className="relative">
      <summary
        className="relative inline-flex h-9 w-9 list-none items-center justify-center rounded-full border border-border bg-background text-foreground shadow-sm transition hover:bg-accent hover:text-accent-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:ring-offset-background disabled:opacity-50"
        aria-label={t("nav.language")}
        aria-disabled={isSaving ? "true" : undefined}
      >
        <svg
          className="h-5 w-5"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="10" />
          <path d="M2 12h20" />
          <path d="M12 2c2.8 2.7 4.5 6.2 4.5 10S14.8 19.3 12 22c-2.8-2.7-4.5-6.2-4.5-10S9.2 4.7 12 2Z" />
        </svg>
        <span className="sr-only">{t("nav.language")}</span>
      </summary>

      <div className="absolute right-0 z-50 mt-2 w-40 rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md">
        {locales.map((code) => (
          <button
            key={code}
            type="button"
            className="flex w-full items-center rounded-sm px-2 py-1.5 text-sm hover:bg-accent hover:text-accent-foreground disabled:opacity-50"
            disabled={isSaving || code === current}
            onClick={async (e) => {
              const next = code as Locale;
              if (!next || next === current) return;
              setIsSaving(true);
              const details = (e.currentTarget.closest("details") as HTMLDetailsElement | null) ?? null;
              if (details) details.open = false;

              const redirect = `${window.location.pathname}${window.location.search}`;
              window.location.href = `/api/locale?locale=${encodeURIComponent(next)}&redirect=${encodeURIComponent(redirect)}`;
            }}
          >
            {t(`language.locales.${code}`)}
            <span className="ml-auto text-xs" aria-hidden="true" style={{ opacity: code === current ? 1 : 0 }}>
              ✓
            </span>
          </button>
        ))}
      </div>
    </details>
  );
}
