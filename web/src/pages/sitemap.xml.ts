import type { APIRoute } from "astro";
import { fetchApiJson } from "../lib/internal-api";
import { buildLocalizedPath, isLocale, locales, stripLocalePrefix, type Locale } from "@pkg/shared";

export const prerender = false;

function escapeXml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

export const GET: APIRoute = async (context) => {
  const payload = await fetchApiJson<{
    seo?: {
      includePaths?: string[];
      excludePaths?: string[];
      changefreq?: string;
      priority?: number;
    };
    posts?: Array<{
      slug: string;
      publishedAt: string | null;
      updatedAt: string | null;
      createdAt: string;
      translations: Array<{ language: string }>;
    }>;
  }>(context.request, "/api/blog/sitemap-data");
  if (!payload) return new Response("Failed to load sitemap data", { status: 500 });

  const includePaths = payload.seo?.includePaths?.length ? payload.seo.includePaths : ["/"];
  const excludePaths = payload.seo?.excludePaths?.length ? payload.seo.excludePaths : [];
  const changefreq = payload.seo?.changefreq || "weekly";
  const priority = typeof payload.seo?.priority === "number" ? payload.seo.priority : 0.5;

  const matchRule = (candidate: string, rule: string) => {
    const normalizedRule = rule.startsWith("/") ? rule : `/${rule}`;
    if (candidate === normalizedRule) return true;
    const prefix = normalizedRule.endsWith("/") ? normalizedRule : `${normalizedRule}/`;
    return candidate.startsWith(prefix);
  };

  const shouldInclude = (path: string) => {
    const normalized = path.startsWith("/") ? path : `/${path}`;
    const withoutLocale = stripLocalePrefix(normalized);
    const isExcluded = excludePaths.some((p) => matchRule(normalized, p) || matchRule(withoutLocale, p));
    if (isExcluded) return false;
    return includePaths.some((p) => matchRule(normalized, p) || matchRule(withoutLocale, p));
  };

  const blogs = Array.isArray(payload.posts) ? payload.posts : [];

  const origin = new URL(context.request.url).origin;
  const nowIso = new Date().toISOString();

  type Entry = { loc: string; lastmod?: string };
  const entries: Entry[] = [];

  const marketingPaths = ["/", "/about", "/contact", "/blog", "/terms", "/privacy"];
  for (const basePath of marketingPaths) {
    for (const locale of locales) {
      const path = buildLocalizedPath({ pathname: basePath, locale });
      if (shouldInclude(path)) entries.push({ loc: `${origin}${path}`, lastmod: nowIso });
    }
  }

  for (const blog of blogs) {
    const last = blog.publishedAt ?? blog.updatedAt ?? blog.createdAt ?? null;
    const lastmod = last ? new Date(last).toISOString() : undefined;
    for (const translation of blog.translations) {
      const lang = String(translation.language ?? "").toLowerCase();
      if (!isLocale(lang)) continue;
      const locale = lang as Locale;
      const path = buildLocalizedPath({ pathname: `/blog/${blog.slug}`, locale });
      if (shouldInclude(path)) entries.push({ loc: `${origin}${path}`, lastmod });
    }
  }

  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    entries
      .map((e) => {
        const lastmod = e.lastmod ? `<lastmod>${escapeXml(e.lastmod)}</lastmod>` : "";
        return `  <url><loc>${escapeXml(e.loc)}</loc>${lastmod}<changefreq>${escapeXml(changefreq)}</changefreq><priority>${escapeXml(String(priority))}</priority></url>`;
      })
      .join("\n") +
    `\n</urlset>\n`;

  return new Response(xml, {
    status: 200,
    headers: {
      "content-type": "application/xml; charset=utf-8",
      "cache-control": "public, max-age=3600",
    },
  });
};
