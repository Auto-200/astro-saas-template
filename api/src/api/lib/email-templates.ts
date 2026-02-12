// Email template helpers: read templates from D1 and render variables (with i18n + fallback support).

import { and, eq } from "drizzle-orm";
import { createDB, emailTemplateTable } from "@pkg/db";
import { defaultLocale, type Locale } from "@pkg/shared";

import type { Env } from "../../env";

export const EMAIL_TEMPLATE_KEYS = ["verify_email", "reset_password", "team_invite"] as const;
export type EmailTemplateKey = (typeof EMAIL_TEMPLATE_KEYS)[number];

export type EmailTemplateData = {
  key: EmailTemplateKey;
  locale: Locale;
  subject: string;
  html: string;
};

export type RenderEmailTemplateResult = {
  subject: string;
  html: string;
  missingVars: string[];
};

function normalizeTemplateText(input: string) {
  // Some seeded SQL templates store literal "\n" sequences instead of real newlines.
  // Normalize to real newlines so HTML doesn't show "\n" in emails.
  return input.replaceAll("\\r\\n", "\n").replaceAll("\\n", "\n").replaceAll("\\r", "\r");
}

function escapeHtml(input: string) {
  return input
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function sanitizeEmailSubject(input: string) {
  // Prevent newline injection in email subjects.
  return input.replaceAll("\r", " ").replaceAll("\n", " ").trim();
}

export function renderTemplateString(params: {
  template: string;
  vars: Record<string, string | number | null | undefined>;
  subject?: boolean;
}): { value: string; missingVars: string[] } {
  const missing = new Set<string>();
  const value = params.template.replace(/{{\s*([a-zA-Z0-9_]+)\s*}}/g, (_, key: string) => {
    const raw = params.vars[key];
    if (raw === null || raw === undefined) {
      missing.add(key);
      // Keep the placeholder so previews can reveal missing keys.
      return `{{${key}}}`;
    }
    return escapeHtml(String(raw));
  });

  return {
    value: params.subject ? sanitizeEmailSubject(value) : value,
    missingVars: Array.from(missing),
  };
}

export function renderEmailTemplate(params: {
  template: EmailTemplateData;
  vars: Record<string, string | number | null | undefined>;
}): RenderEmailTemplateResult {
  const subject = renderTemplateString({ template: params.template.subject, vars: params.vars, subject: true });
  const html = renderTemplateString({ template: params.template.html, vars: params.vars });
  return {
    subject: subject.value,
    html: html.value,
    missingVars: Array.from(new Set([...subject.missingVars, ...html.missingVars])),
  };
}

export async function getEmailTemplate(params: { env: Env; key: EmailTemplateKey; locale: Locale }): Promise<EmailTemplateData | null> {
  if (!params.env.DB) return null;
  const db = createDB({ DB: params.env.DB });
  const row = await db.query.emailTemplateTable.findFirst({
    where: and(eq(emailTemplateTable.key, params.key), eq(emailTemplateTable.locale, params.locale)),
    columns: { key: true, locale: true, subject: true, html: true },
  });

  if (!row) return null;
  return {
    key: row.key as EmailTemplateKey,
    locale: row.locale as Locale,
    subject: normalizeTemplateText(row.subject),
    html: normalizeTemplateText(row.html),
  };
}

export async function getEmailTemplateWithFallback(params: {
  env: Env;
  key: EmailTemplateKey;
  locale: Locale;
}): Promise<{ template: EmailTemplateData; localeUsed: Locale } | null> {
  const primary = await getEmailTemplate(params);
  if (primary) return { template: primary, localeUsed: params.locale };

  if (params.locale !== defaultLocale) {
    const fallback = await getEmailTemplate({ env: params.env, key: params.key, locale: defaultLocale });
    if (fallback) return { template: fallback, localeUsed: defaultLocale };
  }

  return null;
}

export function getAllowedVarsForKey(key: EmailTemplateKey): string[] {
  if (key === "verify_email") return ["username", "siteDomain", "verificationLink", "expireMinutes"];
  if (key === "reset_password") return ["username", "siteDomain", "resetLink"];
  if (key === "team_invite") return ["recipientEmail", "teamName", "inviterName", "inviteLink"];
  return [];
}
