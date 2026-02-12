import { Hono } from "hono";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { createDB, seoConfigTable } from "@pkg/db";

import type { Env } from "../../env";
import { requireSession } from "../lib/require-session";
import { bumpSeoVersion, createDefaultSeoConfig, getSeoConfigCached, SEO_CONFIG_CACHE_KEY } from "../lib/seo-config";

export const adminSeoApi = new Hono<{ Bindings: Env }>();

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

adminSeoApi.get("/api/admin/seo", async (c) => {
  const session = await requireSession(c);
  const err = requireAdmin(session);
  if (err) return err;

  const seo = await getSeoConfigCached({ env: c.env });
  return c.json({ seo });
});

adminSeoApi.post("/api/admin/seo/init", async (c) => {
  const session = await requireSession(c);
  const err = requireAdmin(session);
  if (err) return err;

  const existing = await getSeoConfigCached({ env: c.env });
  if (existing) return c.json({ seo: existing, alreadyInitialized: true });

  const db = requireDB(c.env);
  const defaults = createDefaultSeoConfig({ env: c.env, request: c.req.raw });
  await db.insert(seoConfigTable).values(defaults).returning().catch(() => null);

  // Refresh cache (best effort)
  await c.env.KV?.delete(SEO_CONFIG_CACHE_KEY).catch(() => {});
  const seo = await getSeoConfigCached({ env: c.env });
  await bumpSeoVersion(c.env);

  return c.json({ seo });
});

const updateSeoSchema = z.object({
  siteName: z.string().max(100).optional().nullable(),
  siteDescription: z.string().max(500).optional().nullable(),
  siteUrl: z.string().max(255).optional().nullable(),
  defaultLanguage: z.string().max(10).optional().nullable(),

  organizationType: z.enum(["Organization", "Person"]).optional().nullable(),
  organizationName: z.string().max(100).optional().nullable(),
  organizationLogo: z.string().max(600).optional().nullable(),
  organizationDescription: z.string().max(500).optional().nullable(),

  contactEmail: z.string().email().max(255).optional().nullable(),
  socialLinks: z
    .object({
      twitter: z.string().max(255).optional(),
      facebook: z.string().max(255).optional(),
      linkedin: z.string().max(255).optional(),
      github: z.string().max(255).optional(),
      youtube: z.string().max(255).optional(),
    })
    .optional()
    .nullable(),

  robotsAllowPaths: z.array(z.string().max(200)).max(200).optional(),
  robotsDisallowPaths: z.array(z.string().max(200)).max(200).optional(),
  robotsCustomRules: z.string().max(2000).optional().nullable(),

  sitemapIncludePaths: z.array(z.string().max(200)).max(200).optional(),
  sitemapExcludePaths: z.array(z.string().max(200)).max(200).optional(),
  sitemapChangeFreq: z.enum(["always", "hourly", "daily", "weekly", "monthly", "yearly", "never"]).optional().nullable(),
  sitemapPriority: z.number().min(0).max(1).optional().nullable(),

  googleAnalyticsId: z.string().max(50).optional().nullable(),
  googleSiteVerification: z.string().max(100).optional().nullable(),
  bingSiteVerification: z.string().max(100).optional().nullable(),

  defaultOgImage: z.string().max(600).optional().nullable(),
  defaultTwitterCard: z.enum(["summary", "summary_large_image", "app", "player"]).optional().nullable(),
  defaultKeywords: z.string().max(500).optional().nullable(),

  enableStructuredData: z.boolean().optional(),
  enableBreadcrumbs: z.boolean().optional(),
  enableAuthorSchema: z.boolean().optional(),
});

adminSeoApi.put("/api/admin/seo", async (c) => {
  const session = await requireSession(c);
  const err = requireAdmin(session);
  if (err) return err;

  const body = await c.req.json().catch(() => null);
  const parsed = updateSeoSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "Invalid input" }, 400);

  const db = requireDB(c.env);
  const existing = await db.query.seoConfigTable.findFirst({
    columns: { id: true },
    orderBy: (tbl, { desc }) => [desc(tbl.updatedAt)],
  });

  const values = parsed.data;
  if (existing?.id) {
    await db.update(seoConfigTable).set({ ...values, updatedAt: new Date() }).where(eq(seoConfigTable.id, existing.id));
  } else {
    const defaults = createDefaultSeoConfig({ env: c.env, request: c.req.raw });
    await db.insert(seoConfigTable).values({ ...defaults, ...values }).returning().catch(() => null);
  }

  await c.env.KV?.delete(SEO_CONFIG_CACHE_KEY).catch(() => {});
  const seo = await getSeoConfigCached({ env: c.env });
  await bumpSeoVersion(c.env);

  return c.json({ ok: true, seo });
});

