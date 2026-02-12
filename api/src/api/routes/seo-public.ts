import { Hono } from "hono";

import type { Env } from "../../env";
import { getSeoConfigCached } from "../lib/seo-config";

export const seoPublicApi = new Hono<{ Bindings: Env }>();

seoPublicApi.get("/api/seo/public", async (c) => {
  const seo = await getSeoConfigCached({ env: c.env }).catch(() => null);

  return c.json({
    siteName: seo?.siteName || "Astro SaaS",
    siteDescription: seo?.siteDescription || null,
    siteUrl: seo?.siteUrl || null,
    contactEmail: seo?.contactEmail || "support@example.com",
    socialLinks: seo?.socialLinks || null,
    organizationType: seo?.organizationType || "Organization",
    organizationName: seo?.organizationName || null,
    organizationLogo: seo?.organizationLogo || null,
    organizationDescription: seo?.organizationDescription || null,
    defaultOgImage: seo?.defaultOgImage || null,
    defaultTwitterCard: seo?.defaultTwitterCard || "summary_large_image",
    defaultKeywords: seo?.defaultKeywords || null,
    googleSiteVerification: seo?.googleSiteVerification || null,
    bingSiteVerification: seo?.bingSiteVerification || null,
    enableStructuredData: seo?.enableStructuredData ?? true,
    enableBreadcrumbs: seo?.enableBreadcrumbs ?? true,
    enableAuthorSchema: seo?.enableAuthorSchema ?? true,
    robotsAllowPaths: seo?.robotsAllowPaths?.length ? seo.robotsAllowPaths : ["/"],
    robotsDisallowPaths: seo?.robotsDisallowPaths?.length
      ? seo.robotsDisallowPaths
      : ["/api/", "/admin/", "/dashboard/", "/settings/", "/chat"],
    robotsCustomRules: seo?.robotsCustomRules || null
  });
});
