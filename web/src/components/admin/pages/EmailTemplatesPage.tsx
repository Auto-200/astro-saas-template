import React, { useEffect, useMemo, useState } from "react";
import { locales, type Locale } from "@pkg/shared";
import { useLocale, useT } from "../../i18n/I18nProvider";
import {
  BUTTON_OUTLINE_CLASS,
  BUTTON_PRIMARY_CLASS,
  CARD_CLASS,
  ERROR_BOX_CLASS,
  INPUT_CLASS,
  Page,
  SELECT_CLASS,
  STATUS_BOX_CLASS,
  TEXTAREA_CLASS,
  classNames,
  useApiJson,
} from "../adminShared";

type EmailTemplateKey = "verify_email" | "reset_password" | "team_invite";

type EmailTemplateRow = {
  key: EmailTemplateKey;
  locale: Locale;
  subject: string;
  html: string;
  updatedAt?: string;
  updatedByUserId?: string | null;
};

export function EmailTemplatesPage() {
  const t = useT();
  const apiJson = useApiJson();
  const currentLocale = useLocale();

  const [key, setKey] = useState<EmailTemplateKey>("team_invite");
  const [locale, setLocale] = useState<Locale>(currentLocale);

  const [subject, setSubject] = useState("");
  const [html, setHtml] = useState("");
  const [templateExists, setTemplateExists] = useState(false);

  const [testEmail, setTestEmail] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isSendingTest, setIsSendingTest] = useState(false);

  const [preview, setPreview] = useState<{
    subject: string;
    html: string;
    allowedVars: string[];
    unknownVars: string[];
    missingVars: string[];
  } | null>(null);

  const load = async () => {
    setIsLoading(true);
    setError(null);
    setStatus(null);
    setPreview(null);
    try {
      const res = await apiJson<{ template: EmailTemplateRow | null }>(
        `/api/admin/email-templates?key=${encodeURIComponent(key)}&locale=${encodeURIComponent(locale)}`
      );
      if (res.template) {
        setTemplateExists(true);
        setSubject(res.template.subject ?? "");
        setHtml(res.template.html ?? "");
      } else {
        setTemplateExists(false);
        setSubject("");
        setHtml("");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : t("admin.emailTemplates.loadFailed"));
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [key, locale]);

  const keyOptions = useMemo(
    () => [
      { value: "verify_email" as const, label: t("admin.emailTemplates.keys.verifyEmail") },
      { value: "reset_password" as const, label: t("admin.emailTemplates.keys.resetPassword") },
      { value: "team_invite" as const, label: t("admin.emailTemplates.keys.teamInvite") },
    ],
    [t]
  );

  return (
    <Page title={t("admin.emailTemplates.title")}>
      <div className="text-sm text-muted-foreground">{t("admin.emailTemplates.description")}</div>

      {error ? <div className={classNames("mt-4", ERROR_BOX_CLASS)}>{error}</div> : null}
      {status ? <div className={classNames("mt-4", STATUS_BOX_CLASS)}>{status}</div> : null}

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <div className={CARD_CLASS}>
          <div className="text-sm font-semibold">{t("admin.emailTemplates.pickTitle")}</div>
          <div className="mt-4 space-y-3">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {t("admin.emailTemplates.fields.templateKey")}
              </div>
              <select
                className={classNames("mt-2", SELECT_CLASS)}
                value={key}
                onChange={(e) => setKey(e.target.value as EmailTemplateKey)}
              >
                {keyOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {t("admin.emailTemplates.fields.locale")}
              </div>
              <select
                className={classNames("mt-2", SELECT_CLASS)}
                value={locale}
                onChange={(e) => setLocale(e.target.value as Locale)}
              >
                {locales.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
            </div>

            {isLoading ? <div className="text-sm text-muted-foreground">{t("common.loading")}</div> : null}
            {!isLoading && !templateExists ? (
              <div className={STATUS_BOX_CLASS}>{t("admin.emailTemplates.missingTemplateHint", { locale })}</div>
            ) : null}
          </div>

          <div className="mt-6 border-t border-border pt-4">
            <div className="text-sm font-semibold">{t("admin.emailTemplates.varsTitle")}</div>
            <div className="mt-2 text-sm text-muted-foreground">{t("admin.emailTemplates.varsHint")}</div>
            <div className="mt-3 space-y-2 text-sm">
              {(preview?.allowedVars?.length ? preview.allowedVars : null)?.map((v) => (
                <div key={v} className="font-mono">
                  {"{{"}
                  {v}
                  {"}}"}
                </div>
              )) ?? <div className="text-sm text-muted-foreground">{t("admin.emailTemplates.varsLoadHint")}</div>}

              {preview?.unknownVars?.length ? (
                <div className={classNames("mt-4", ERROR_BOX_CLASS)}>
                  {t("admin.emailTemplates.unknownVars")}: {preview.unknownVars.join(", ")}
                </div>
              ) : null}
              {preview?.missingVars?.length ? (
                <div className={classNames("mt-3", STATUS_BOX_CLASS)}>
                  {t("admin.emailTemplates.missingVars")}: {preview.missingVars.join(", ")}
                </div>
              ) : null}
            </div>
          </div>
        </div>

        <div className="lg:col-span-2 space-y-6">
          <div className={CARD_CLASS}>
            <div className="text-sm font-semibold">{t("admin.emailTemplates.editorTitle")}</div>
            <div className="mt-4 space-y-4">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {t("admin.emailTemplates.fields.subject")}
                </div>
                <input
                  className={classNames("mt-2", INPUT_CLASS)}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder={t("admin.emailTemplates.placeholders.subject")}
                />
              </div>

              <div>
                <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {t("admin.emailTemplates.fields.html")}
                </div>
                <textarea
                  className={classNames("mt-2", TEXTAREA_CLASS, "min-h-[260px] font-mono")}
                  value={html}
                  onChange={(e) => setHtml(e.target.value)}
                  placeholder={t("admin.emailTemplates.placeholders.html")}
                />
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2">
              <button
                className={BUTTON_PRIMARY_CLASS}
                disabled={isSaving || !subject.trim() || !html.trim()}
                onClick={async () => {
                  setIsSaving(true);
                  setError(null);
                  setStatus(null);
                  try {
                    await apiJson("/api/admin/email-templates", {
                      method: "PUT",
                      headers: { "content-type": "application/json" },
                      body: JSON.stringify({ key, locale, subject, html }),
                    });
                    setTemplateExists(true);
                    setStatus(t("admin.emailTemplates.saved"));
                  } catch (e) {
                    setError(e instanceof Error ? e.message : t("admin.emailTemplates.saveFailed"));
                  } finally {
                    setIsSaving(false);
                  }
                }}
              >
                {isSaving ? t("admin.emailTemplates.saving") : t("admin.emailTemplates.save")}
              </button>

              <button
                className={BUTTON_OUTLINE_CLASS}
                disabled={isPreviewing || !subject.trim() || !html.trim()}
                onClick={async () => {
                  setIsPreviewing(true);
                  setError(null);
                  setStatus(null);
                  try {
                    const res = await apiJson<{
                      subject: string;
                      html: string;
                      allowedVars: string[];
                      unknownVars: string[];
                      missingVars: string[];
                    }>("/api/admin/email-templates/preview", {
                      method: "POST",
                      headers: { "content-type": "application/json" },
                      body: JSON.stringify({ key, locale, subject, html }),
                    });
                    setPreview(res);
                    setStatus(t("admin.emailTemplates.previewReady"));
                  } catch (e) {
                    setError(e instanceof Error ? e.message : t("admin.emailTemplates.previewFailed"));
                  } finally {
                    setIsPreviewing(false);
                  }
                }}
              >
                {isPreviewing ? t("admin.emailTemplates.previewing") : t("admin.emailTemplates.preview")}
              </button>

              <button className={BUTTON_OUTLINE_CLASS} onClick={() => load()}>
                {t("common.refresh")}
              </button>
            </div>
          </div>

          <div className={CARD_CLASS}>
            <div className="text-sm font-semibold">{t("admin.emailTemplates.testSendTitle")}</div>
            <div className="mt-2 text-sm text-muted-foreground">{t("admin.emailTemplates.testSendHint")}</div>
            <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
              <input
                className={classNames(INPUT_CLASS, "flex-1")}
                value={testEmail}
                onChange={(e) => setTestEmail(e.target.value)}
                placeholder={t("admin.emailTemplates.placeholders.testEmail")}
              />
              <button
                className={BUTTON_OUTLINE_CLASS}
                disabled={isSendingTest || !testEmail.trim() || !subject.trim() || !html.trim()}
                onClick={async () => {
                  setIsSendingTest(true);
                  setError(null);
                  setStatus(null);
                  try {
                    const res = await apiJson<{ ok: true; skipped?: boolean; missingVars?: string[] }>(
                      "/api/admin/email-templates/test-send",
                      {
                        method: "POST",
                        headers: { "content-type": "application/json" },
                        body: JSON.stringify({ key, locale, toEmail: testEmail, subject, html }),
                      }
                    );
                    if (res.skipped) {
                      setStatus(t("admin.emailTemplates.testSendSkipped"));
                    } else {
                      setStatus(t("admin.emailTemplates.testSent"));
                    }
                    if (res.missingVars?.length) {
                      setStatus((prev) => `${prev ?? ""} ${t("admin.emailTemplates.missingVars")}: ${res.missingVars!.join(", ")}`.trim());
                    }
                  } catch (e) {
                    setError(e instanceof Error ? e.message : t("admin.emailTemplates.testSendFailed"));
                  } finally {
                    setIsSendingTest(false);
                  }
                }}
              >
                {isSendingTest ? t("admin.emailTemplates.testSending") : t("admin.emailTemplates.testSend")}
              </button>
            </div>
          </div>

          {preview?.html ? (
            <div className={CARD_CLASS}>
              <div className="text-sm font-semibold">{t("admin.emailTemplates.previewTitle")}</div>
              <div className="mt-3 text-sm text-muted-foreground">{preview.subject}</div>
              <iframe className="mt-4 h-[70vh] w-full rounded-xl border border-border bg-background" sandbox="" srcDoc={preview.html} />
            </div>
          ) : null}
        </div>
      </div>
    </Page>
  );
}

