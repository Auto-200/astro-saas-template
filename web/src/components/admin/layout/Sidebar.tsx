import React, { useMemo } from "react";
import { Link, useLocation } from "wouter";
import { useT } from "../../i18n/I18nProvider";
import { classNames } from "../adminShared";

export function Sidebar() {
  const [location] = useLocation();
  const t = useT();
  const items = useMemo(
    () => [
      { href: "/", label: t("admin.sidebar.overview") },
      { href: "/blog", label: t("admin.sidebar.blog") },
      { href: "/seo", label: t("admin.sidebar.seo") },
      { href: "/email", label: t("admin.sidebar.emailTemplates") },
      { href: "/users", label: t("admin.sidebar.users") },
    ],
    [t]
  );

  return (
    <aside className="w-64 shrink-0 border-r border-border bg-sidebar text-sidebar-foreground">
      <div className="px-5 py-4">
        <div className="text-sm font-semibold tracking-wide">{t("admin.sidebar.title")}</div>
        <div className="mt-1 text-xs text-muted-foreground">{t("admin.sidebar.subtitle")}</div>
      </div>
      <nav className="px-2 pb-4">
        {items.map((item) => {
          const isActive = location === item.href;
          const linkClass = classNames(
            "flex items-center rounded-md px-3 py-2 text-sm transition",
            isActive
              ? "bg-accent text-accent-foreground"
              : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
          );
          return (
            <Link key={item.href} href={item.href} className={linkClass}>
              {item.label}
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}

