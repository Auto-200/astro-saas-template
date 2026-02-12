import React, { useState } from "react";
import { useLocation } from "wouter";
import { locales, type Locale } from "@pkg/shared";
import { useT } from "../../../i18n/I18nProvider";
import {
  BUTTON_OUTLINE_CLASS,
  BUTTON_PRIMARY_CLASS,
  CARD_CLASS,
  ERROR_BOX_CLASS,
  INPUT_CLASS,
  Page,
  SELECT_CLASS,
  classNames,
  useApiJson,
} from "../../adminShared";

export function BlogCreatePage() {
  const t = useT();
  const apiJson = useApiJson();
  const [, setLocation] = useLocation();
  const [slug, setSlug] = useState("");
  const [defaultLanguage, setDefaultLanguage] = useState<Locale>("en");
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  return (
    <Page title={t("admin.blog.createTitle")}>
      <div className={classNames(CARD_CLASS, "max-w-xl")}>
        <div className="text-sm text-muted-foreground">{t("admin.blog.slugHelp")}</div>

        <div className="mt-4 grid gap-3">
          <label className="text-xs font-semibold">{t("admin.blog.slugLabel")}</label>
          <input
            className={INPUT_CLASS}
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            placeholder={t("admin.blog.slugPlaceholder")}
          />

          <label className="mt-2 text-xs font-semibold">{t("admin.blog.defaultLanguageLabel")}</label>
          <select
            className={SELECT_CLASS}
            value={defaultLanguage}
            onChange={(e) => {
              const raw = String(e.target.value ?? "").toLowerCase();
              setDefaultLanguage(locales.includes(raw as Locale) ? (raw as Locale) : "en");
            }}
          >
            {locales.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>

          {error ? <div className={ERROR_BOX_CLASS}>{error}</div> : null}

          <div className="mt-2 flex gap-3">
            <button
              className={classNames(BUTTON_OUTLINE_CLASS, "disabled:opacity-50")}
              onClick={() => setLocation("/blog")}
              disabled={isSaving}
            >
              {t("common.cancel")}
            </button>
            <button
              className={classNames(BUTTON_PRIMARY_CLASS, "disabled:opacity-50")}
              disabled={isSaving}
              onClick={async () => {
                setIsSaving(true);
                setError(null);
                try {
                  const data = await apiJson<{ blogId: string; slug: string }>("/api/admin/blog/posts", {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ slug, defaultLanguage }),
                  });
                  setLocation(`/blog/${encodeURIComponent(data.blogId)}/edit`);
                } catch (e) {
                  setError(e instanceof Error ? e.message : t("admin.blog.createFailed"));
                } finally {
                  setIsSaving(false);
                }
              }}
            >
              {isSaving ? t("admin.blog.creating") : t("admin.blog.createAction")}
            </button>
          </div>
        </div>
      </div>
    </Page>
  );
}

