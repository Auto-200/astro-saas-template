import { createDB, seoConfigTable, type SeoConfig } from "@pkg/db";
import { desc } from "drizzle-orm";

import type { Env } from "../../env";

export const SEO_CONFIG_CACHE_KEY = "seo:config:v1";
export const SEO_VERSION_KEY = "seo:version";

export type SeoConfigData = {
  id: string;

  siteName: string | null;
  siteDescription: string | null;
  siteUrl: string | null;
  defaultLanguage: string | null;

  organizationType: "Organization" | "Person" | null;
  organizationName: string | null;
  organizationLogo: string | null;
  organizationDescription: string | null;

  contactEmail: string | null;
  socialLinks:
    | {
        twitter?: string;
        facebook?: string;
        linkedin?: string;
        github?: string;
        youtube?: string;
      }
    | null;

  robotsAllowPaths: string[];
  robotsDisallowPaths: string[];
  robotsCustomRules: string | null;

  sitemapIncludePaths: string[];
  sitemapExcludePaths: string[];
  sitemapChangeFreq: "always" | "hourly" | "daily" | "weekly" | "monthly" | "yearly" | "never" | null;
  sitemapPriority: number | null;

  googleAnalyticsId: string | null;
  googleSiteVerification: string | null;
  bingSiteVerification: string | null;

  defaultOgImage: string | null;
  defaultTwitterCard: "summary" | "summary_large_image" | "app" | "player" | null;
  defaultKeywords: string | null;

  enableStructuredData: boolean;
  enableBreadcrumbs: boolean;
  enableAuthorSchema: boolean;
};

function normalizeSeoConfig(row: SeoConfig): SeoConfigData {
  return {
    id: row.id,

    siteName: row.siteName ?? null,
    siteDescription: row.siteDescription ?? null,
    siteUrl: row.siteUrl ?? null,
    defaultLanguage: row.defaultLanguage ?? null,

    organizationType: (row.organizationType as "Organization" | "Person" | null) ?? null,
    organizationName: row.organizationName ?? null,
    organizationLogo: row.organizationLogo ?? null,
    organizationDescription: row.organizationDescription ?? null,

    contactEmail: row.contactEmail ?? null,
    socialLinks: row.socialLinks ?? null,

    robotsAllowPaths: Array.isArray(row.robotsAllowPaths) ? row.robotsAllowPaths : [],
    robotsDisallowPaths: Array.isArray(row.robotsDisallowPaths) ? row.robotsDisallowPaths : [],
    robotsCustomRules: row.robotsCustomRules ?? null,

    sitemapIncludePaths: Array.isArray(row.sitemapIncludePaths) ? row.sitemapIncludePaths : [],
    sitemapExcludePaths: Array.isArray(row.sitemapExcludePaths) ? row.sitemapExcludePaths : [],
    sitemapChangeFreq: row.sitemapChangeFreq ?? null,
    sitemapPriority: typeof row.sitemapPriority === "number" ? row.sitemapPriority : null,

    googleAnalyticsId: row.googleAnalyticsId ?? null,
    googleSiteVerification: row.googleSiteVerification ?? null,
    bingSiteVerification: row.bingSiteVerification ?? null,

    defaultOgImage: row.defaultOgImage ?? null,
    defaultTwitterCard: row.defaultTwitterCard ?? null,
    defaultKeywords: row.defaultKeywords ?? null,

    enableStructuredData: Boolean(row.enableStructuredData),
    enableBreadcrumbs: Boolean(row.enableBreadcrumbs),
    enableAuthorSchema: Boolean(row.enableAuthorSchema),
  };
}

async function getSeoConfigFromDB(env: Env): Promise<SeoConfigData | null> {
  if (!env.DB) return null;
  const db = createDB({ DB: env.DB });
  const row = await db.query.seoConfigTable.findFirst({
    orderBy: [desc(seoConfigTable.updatedAt)],
  });
  if (!row) return null;
  return normalizeSeoConfig(row);
}

export async function getSeoConfigCached(params: { env: Env }): Promise<SeoConfigData | null> {
  const { env } = params;
  if (env.KV) {
    const cached = await env.KV.get(SEO_CONFIG_CACHE_KEY).catch(() => null);
    if (cached) {
      try {
        return JSON.parse(cached) as SeoConfigData;
      } catch {
        // fall through to DB
      }
    }
  }

  const dbRow = await getSeoConfigFromDB(env);
  if (dbRow && env.KV) {
    await env.KV.put(SEO_CONFIG_CACHE_KEY, JSON.stringify(dbRow), { expirationTtl: 3600 }).catch(() => {});
  }
  return dbRow;
}

export async function setSeoConfigCache(params: { env: Env; value: SeoConfigData | null }) {
  const { env, value } = params;
  if (!env.KV) return;
  if (!value) {
    await env.KV.delete(SEO_CONFIG_CACHE_KEY).catch(() => {});
    return;
  }
  await env.KV.put(SEO_CONFIG_CACHE_KEY, JSON.stringify(value), { expirationTtl: 3600 }).catch(() => {});
}

export async function bumpSeoVersion(env: Env) {
  if (!env.KV) return;
  const current = Number.parseInt((await env.KV.get(SEO_VERSION_KEY).catch(() => null)) ?? "0", 10) || 0;
  await env.KV.put(SEO_VERSION_KEY, String(current + 1)).catch(() => {});
}

export function createDefaultSeoConfig(params: { env: Env; request: Request }): Omit<SeoConfigData, "id"> {
  const siteUrl = params.env.SITE_URL ?? new URL(params.request.url).origin;
  return {
    siteName: "Astro SaaS",
    siteDescription: "Astro + Cloudflare Workers SaaS template.",
    siteUrl,
    defaultLanguage: "en",

    organizationType: "Organization",
    organizationName: "Astro SaaS",
    organizationLogo: null,
    organizationDescription: "Astro + Cloudflare Workers SaaS template.",

    contactEmail: null,
    socialLinks: null,

    robotsAllowPaths: ["/"],
    robotsDisallowPaths: ["/admin/", "/dashboard/", "/api/"],
    robotsCustomRules: null,

    sitemapIncludePaths: ["/"],
    sitemapExcludePaths: [],
    sitemapChangeFreq: "weekly",
    sitemapPriority: 0.5,

    googleAnalyticsId: null,
    googleSiteVerification: null,
    bingSiteVerification: null,

    defaultOgImage: null,
    defaultTwitterCard: "summary_large_image",
    defaultKeywords: null,

    enableStructuredData: true,
    enableBreadcrumbs: true,
    enableAuthorSchema: true,
  };
}
