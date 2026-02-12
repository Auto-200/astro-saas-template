import { defaultLocale, type Locale } from "@pkg/shared";

import type { Env } from "../../env";
import { EMAIL_VERIFICATION_TOKEN_EXPIRATION_SECONDS } from "../consts";
import { getAllowedVarsForKey, getEmailTemplateWithFallback, renderEmailTemplate, type EmailTemplateKey } from "./email-templates";

export type SendEmailParams = {
  to: string;
  subject: string;
  html: string;
};

function getSiteUrl(env: Env) {
  return env.SITE_URL ?? "http://localhost:4321";
}

function getSiteDomain(env: Env) {
  try {
    return new URL(getSiteUrl(env)).hostname;
  } catch {
    return "example.com";
  }
}

function getFromAddress(env: Env) {
  return env.EMAIL_FROM ?? `noreply@${getSiteDomain(env)}`;
}

function isProd(env: Env) {
  return env.APP_ENV === "production" || env.NODE_ENV === "production";
}

function ensureValidLocale(value: string | null | undefined): Locale {
  const lower = String(value ?? "").toLowerCase();
  if (lower === "en" || lower === "zh" || lower === "ja") return lower as Locale;
  return defaultLocale;
}

async function maybeRenderConfiguredTemplate(params: {
  env: Env;
  key: EmailTemplateKey;
  locale: Locale;
  vars: Record<string, string | number | null | undefined>;
}): Promise<{ subject: string; html: string; missingVars: string[] } | null> {
  const found = await getEmailTemplateWithFallback({ env: params.env, key: params.key, locale: params.locale });
  if (!found) return null;
  const rendered = renderEmailTemplate({ template: found.template, vars: params.vars });
  return {
    subject: rendered.subject,
    html: rendered.html,
    missingVars: rendered.missingVars,
  };
}

export async function sendEmail(env: Env, params: SendEmailParams) {
  const apiKey = env.RESEND_API_KEY;
  if (!apiKey) throw new Error("RESEND_API_KEY is not set");

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      from: getFromAddress(env),
      to: [params.to],
      subject: params.subject,
      html: params.html,
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    console.error("[email] resend failed:", res.status, body);
    throw new Error("Failed to send email");
  }
}

export async function sendVerificationEmail(params: {
  env: Env;
  email: string;
  token: string;
  username: string;
  locale?: Locale;
}) {
  const link = new URL("/verify-email", getSiteUrl(params.env));
  link.searchParams.set("token", params.token);
  if (!isProd(params.env)) {
    // Match reference project behavior: in dev we don't send emails, we print the link to console.
    console.warn("\n\n\nVerification url: ", link.toString());
    return;
  }

  const locale = ensureValidLocale(params.locale);
  const siteDomain = getSiteDomain(params.env);
  const key: EmailTemplateKey = "verify_email";
  const vars = {
    username: params.username,
    siteDomain,
    verificationLink: link.toString(),
    expireMinutes: Math.max(1, Math.round(EMAIL_VERIFICATION_TOKEN_EXPIRATION_SECONDS / 60)),
  };

  const configured = await maybeRenderConfiguredTemplate({ env: params.env, key, locale, vars });
  if (!configured) {
    throw new Error(`Email template not found: ${key} (${locale})`);
  }
  const html = "<!doctype html>" + configured.html;

  await sendEmail(params.env, {
    to: params.email,
    subject: configured.subject,
    html,
  });

  if (configured.missingVars?.length) {
    console.warn(`[email] template "${key}" missing vars:`, configured.missingVars, "allowed:", getAllowedVarsForKey(key));
  }
}

export async function sendResetPasswordEmail(params: {
  env: Env;
  email: string;
  token: string;
  username: string;
  locale?: Locale;
}) {
  const link = new URL("/reset-password", getSiteUrl(params.env));
  link.searchParams.set("token", params.token);
  if (!isProd(params.env)) {
    console.warn("\n\n\nPassword reset url: ", link.toString());
    return;
  }

  const locale = ensureValidLocale(params.locale);
  const siteDomain = getSiteDomain(params.env);
  const key: EmailTemplateKey = "reset_password";
  const vars = {
    username: params.username,
    siteDomain,
    resetLink: link.toString(),
  };

  const configured = await maybeRenderConfiguredTemplate({ env: params.env, key, locale, vars });
  if (!configured) {
    throw new Error(`Email template not found: ${key} (${locale})`);
  }
  const html = "<!doctype html>" + configured.html;

  await sendEmail(params.env, {
    to: params.email,
    subject: configured.subject,
    html,
  });

  if (configured.missingVars?.length) {
    console.warn(`[email] template "${key}" missing vars:`, configured.missingVars, "allowed:", getAllowedVarsForKey(key));
  }
}

export async function sendTeamInvitationEmail(params: {
  env: Env;
  email: string;
  invitationToken: string;
  teamName: string;
  inviterName: string;
  locale?: Locale;
}) {
  const link = new URL("/team-invite", getSiteUrl(params.env));
  link.searchParams.set("token", params.invitationToken);
  if (!isProd(params.env)) {
    console.warn("\n\n\nTeam invitation url: ", link.toString());
    return;
  }

  const locale = ensureValidLocale(params.locale);
  const siteDomain = getSiteDomain(params.env);
  const key: EmailTemplateKey = "team_invite";
  const vars = {
    recipientEmail: params.email,
    siteDomain,
    inviteLink: link.toString(),
    teamName: params.teamName,
    inviterName: params.inviterName,
  };

  const configured = await maybeRenderConfiguredTemplate({ env: params.env, key, locale, vars });
  if (!configured) {
    throw new Error(`Email template not found: ${key} (${locale})`);
  }
  const html = "<!doctype html>" + configured.html;

  await sendEmail(params.env, {
    to: params.email,
    subject: configured.subject,
    html,
  });

  if (configured.missingVars?.length) {
    console.warn(`[email] template "${key}" missing vars:`, configured.missingVars, "allowed:", getAllowedVarsForKey(key));
  }
}
