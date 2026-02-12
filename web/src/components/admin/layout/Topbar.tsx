import React from "react";
import ThemeSwitch from "../../ui/ThemeSwitch";
import { LocaleSwitch } from "../../i18n/LocaleSwitch";
import { useT } from "../../i18n/I18nProvider";

export function Topbar() {
  const t = useT();
  return (
    <header className="sticky top-0 z-40 flex items-center justify-between border-b border-border bg-background/70 px-6 py-4 backdrop-blur supports-[backdrop-filter]:bg-background/50">
      <div className="text-sm text-muted-foreground">{t("admin.topbar.title")}</div>
      <div className="flex items-center gap-3">
        <ThemeSwitch />
        <LocaleSwitch />
        <a className="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground" href="/dashboard">
          {t("admin.topbar.backToDashboard")}
        </a>
        <button
          className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground shadow-sm transition hover:bg-accent hover:text-accent-foreground"
          onClick={async () => {
            await fetch("/api/auth/logout", { method: "POST", credentials: "include" }).catch(() => {});
            window.location.href = "/sign-in";
          }}
        >
          {t("common.logout")}
        </button>
      </div>
    </header>
  );
}

