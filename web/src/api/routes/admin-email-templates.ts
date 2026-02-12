// Admin email template management: store templates in D1 and provide preview/test-send endpoints.

import { Hono } from "hono";
import { z } from "zod";
import { and, desc, eq, sql } from "drizzle-orm";

import type { Env } from "../../env";
import { createDB, emailTemplateTable } from "@pkg/db";
import { locales, type Locale } from "@pkg/shared";
import { requireSession } from "../lib/require-session";
import { sendEmail } from "../lib/email";
import { getAllowedVarsForKey, renderEmailTemplate, renderTemplateString, type EmailTemplateKey } from "../lib/email-templates";
import { EMAIL_VERIFICATION_TOKEN_EXPIRATION_SECONDS } from "../consts";

export const adminEmailTemplatesApi = new Hono<{ Bindings: Env }>();

const templateKeys = ["verify_email", "reset_password", "team_invite"] as const;

function normalizeTemplateText(input: string) {
  return input.replaceAll("\\r\\n", "\n").replaceAll("\\n", "\n").replaceAll("\\r", "\r");
}

function requireDB(env: Env) {
  if (!env.DB) throw new Error("DB not configured");
  return createDB({ DB: env.DB });
}

function requireAdmin(session: Awaited<ReturnType<typeof requireSession>>) {
  if (session.user.role !== "admin") {
    return new Response(JSON.stringify({ error: "Admin access required" }), {
      status: 403,
      headers: { "content-type": "application/json" },
    });
  }
  return null;
}

function isProd(env: Env) {
  return env.APP_ENV === "production" || env.NODE_ENV === "production";
}

function getSiteUrl(env: Env, request: Request) {
  return env.SITE_URL ?? new URL(request.url).origin;
}

function getSiteDomain(env: Env, request: Request) {
  try {
    return new URL(getSiteUrl(env, request)).hostname;
  } catch {
    return "example.com";
  }
}

function buildSampleVars(params: { env: Env; request: Request; key: EmailTemplateKey; toEmail?: string }) {
  const siteUrl = getSiteUrl(params.env, params.request);
  const siteDomain = getSiteDomain(params.env, params.request);

  if (params.key === "verify_email") {
    return {
      username: "johndoe",
      siteDomain,
      verificationLink: new URL("/verify-email?token=preview_token", siteUrl).toString(),
      expireMinutes: Math.max(1, Math.round(EMAIL_VERIFICATION_TOKEN_EXPIRATION_SECONDS / 60)),
    } as const;
  }

  if (params.key === "reset_password") {
    return {
      username: "johndoe",
      siteDomain,
      resetLink: new URL("/reset-password?token=preview_token", siteUrl).toString(),
    } as const;
  }

  return {
    recipientEmail: params.toEmail ?? "user@example.com",
    teamName: "Example Team",
    inviterName: "Admin",
    inviteLink: new URL("/team-invite?token=preview_token", siteUrl).toString(),
  } as const;
}

function extractTemplateVars(template: string): string[] {
  const used = new Set<string>();
  const re = /{{\s*([a-zA-Z0-9_]+)\s*}}/g;
  for (const match of template.matchAll(re)) {
    const key = match[1]?.trim();
    if (key) used.add(key);
  }
  return Array.from(used);
}

const listQuerySchema = z.object({
  key: z.enum(templateKeys).optional(),
  locale: z.enum(locales).optional(),
});

adminEmailTemplatesApi.get("/api/admin/email-templates", async (c) => {
  const session = await requireSession(c);
  const err = requireAdmin(session);
  if (err) return err;

  if (!c.env.DB) return c.json({ error: "DB not configured" }, 500);

  const parsed = listQuerySchema.safeParse({
    key: c.req.query("key") ?? undefined,
    locale: c.req.query("locale") ?? undefined,
  });
  if (!parsed.success) return c.json({ error: "Invalid input" }, 400);

  const db = requireDB(c.env);

  if (parsed.data.key && parsed.data.locale) {
    const row = await db.query.emailTemplateTable.findFirst({
      where: and(eq(emailTemplateTable.key, parsed.data.key), eq(emailTemplateTable.locale, parsed.data.locale)),
      columns: {
        key: true,
        locale: true,
        subject: true,
        html: true,
        updatedAt: true,
        updatedByUserId: true,
      },
    });
    if (!row) return c.json({ template: null });
    return c.json({
      template: {
        ...row,
        subject: normalizeTemplateText(row.subject),
        html: normalizeTemplateText(row.html),
      },
    });
  }

  const rows = await db.query.emailTemplateTable.findMany({
    orderBy: [desc(emailTemplateTable.updatedAt)],
    columns: {
      key: true,
      locale: true,
      subject: true,
      updatedAt: true,
      updatedByUserId: true,
    },
  });

  return c.json({ templates: rows });
});

const upsertSchema = z.object({
  key: z.enum(templateKeys),
  locale: z.enum(locales),
  subject: z.string().min(1).max(255),
  html: z.string().min(1).max(200_000),
});

adminEmailTemplatesApi.put("/api/admin/email-templates", async (c) => {
  const session = await requireSession(c);
  const err = requireAdmin(session);
  if (err) return err;

  if (!c.env.DB) return c.json({ error: "DB not configured" }, 500);

  const body = await c.req.json().catch(() => null);
  const parsed = upsertSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "Invalid input" }, 400);

  const db = requireDB(c.env);
  const now = new Date();

  await db
    .insert(emailTemplateTable)
    .values({
      key: parsed.data.key,
      locale: parsed.data.locale,
      subject: parsed.data.subject,
      html: parsed.data.html,
      updatedByUserId: session.userId,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [emailTemplateTable.key, emailTemplateTable.locale],
      set: {
        subject: parsed.data.subject,
        html: parsed.data.html,
        updatedByUserId: session.userId,
        updatedAt: now,
        updateCounter: sql`${emailTemplateTable.updateCounter} + 1`,
      },
    });

  const template = await db.query.emailTemplateTable.findFirst({
    where: and(eq(emailTemplateTable.key, parsed.data.key), eq(emailTemplateTable.locale, parsed.data.locale)),
    columns: {
      key: true,
      locale: true,
      subject: true,
      html: true,
      updatedAt: true,
      updatedByUserId: true,
    },
  });

  if (!template) return c.json({ ok: true, template: null });
  return c.json({
    ok: true,
    template: {
      ...template,
      subject: normalizeTemplateText(template.subject),
      html: normalizeTemplateText(template.html),
    },
  });
});

const previewSchema = z.object({
  key: z.enum(templateKeys),
  locale: z.enum(locales),
  subject: z.string().min(1).max(255),
  html: z.string().min(1).max(200_000),
});

adminEmailTemplatesApi.post("/api/admin/email-templates/preview", async (c) => {
  const session = await requireSession(c);
  const err = requireAdmin(session);
  if (err) return err;

  const body = await c.req.json().catch(() => null);
  const parsed = previewSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "Invalid input" }, 400);

  const key = parsed.data.key as EmailTemplateKey;
  const allowedVars = getAllowedVarsForKey(key);
  const vars = buildSampleVars({ env: c.env, request: c.req.raw, key });

  const subject = renderTemplateString({ template: parsed.data.subject, vars, subject: true });
  const html = renderTemplateString({ template: parsed.data.html, vars });

  const usedVars = Array.from(new Set([...extractTemplateVars(parsed.data.subject), ...extractTemplateVars(parsed.data.html)]));
  const unknownVars = usedVars.filter((v) => !allowedVars.includes(v));

  return c.json({
    ok: true,
    allowedVars,
    unknownVars,
    missingVars: Array.from(new Set([...subject.missingVars, ...html.missingVars])),
    subject: subject.value,
    html: "<!doctype html>" + html.value,
    locale: parsed.data.locale as Locale,
  });
});

const testSendSchema = z.object({
  key: z.enum(templateKeys),
  locale: z.enum(locales),
  toEmail: z.string().email(),
  subject: z.string().min(1).max(255).optional(),
  html: z.string().min(1).max(200_000).optional(),
});

adminEmailTemplatesApi.post("/api/admin/email-templates/test-send", async (c) => {
  const session = await requireSession(c);
  const err = requireAdmin(session);
  if (err) return err;

  const body = await c.req.json().catch(() => null);
  const parsed = testSendSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "Invalid input" }, 400);

  const key = parsed.data.key as EmailTemplateKey;
  const vars = buildSampleVars({ env: c.env, request: c.req.raw, key, toEmail: parsed.data.toEmail });

  let subject: string;
  let html: string;
  let missingVars: string[] = [];
  let localeUsed: Locale = parsed.data.locale as Locale;

  const hasSubject = typeof parsed.data.subject === "string";
  const hasHtml = typeof parsed.data.html === "string";
  if (hasSubject !== hasHtml) {
    return c.json({ error: "subject and html must be provided together" }, 400);
  }

  if (hasSubject && hasHtml) {
    const rendered = renderEmailTemplate({
      template: { key, locale: parsed.data.locale as Locale, subject: parsed.data.subject!, html: parsed.data.html! },
      vars,
    });
    subject = rendered.subject;
    html = "<!doctype html>" + rendered.html;
    missingVars = rendered.missingVars;
  } else {
    if (!c.env.DB) return c.json({ error: "DB not configured" }, 500);

    const db = requireDB(c.env);
    let row = await db.query.emailTemplateTable.findFirst({
      where: and(eq(emailTemplateTable.key, parsed.data.key), eq(emailTemplateTable.locale, parsed.data.locale)),
      columns: { subject: true, html: true },
    });
    if (!row && parsed.data.locale !== "en") {
      row = await db.query.emailTemplateTable.findFirst({
        where: and(eq(emailTemplateTable.key, parsed.data.key), eq(emailTemplateTable.locale, "en")),
        columns: { subject: true, html: true },
      });
      if (row) localeUsed = "en";
    }
    if (row?.subject && row?.html) {
      const rendered = renderEmailTemplate({
        template: {
          key,
          locale: localeUsed,
          subject: normalizeTemplateText(row.subject),
          html: normalizeTemplateText(row.html),
        },
        vars,
      });
      subject = rendered.subject;
      html = "<!doctype html>" + rendered.html;
      missingVars = rendered.missingVars;
    } else {
      return c.json({ error: `Email template not found: ${key} (${parsed.data.locale})` }, 404);
    }
  }

  if (!isProd(c.env)) {
    console.warn("\n\n\n[email] admin test-send skipped (not production)");
    console.warn("to:", parsed.data.toEmail);
    console.warn("subject:", subject);
    return c.json({ ok: true, skipped: true, subject, missingVars, localeUsed });
  }

  await sendEmail(c.env, { to: parsed.data.toEmail, subject, html });
  return c.json({ ok: true, subject, missingVars, localeUsed });
});
