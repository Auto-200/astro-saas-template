import type { APIRoute } from "astro";
import { getEnvFromAstroLocals } from "../lib/astro-env";
import { getSeoConfigCached } from "../api/lib/seo-config";

export const prerender = false;

export const GET: APIRoute = async (context) => {
  const url = new URL(context.request.url);
  const base = url.origin;

  const env = getEnvFromAstroLocals(context.locals);
  const seo = await getSeoConfigCached({ env }).catch(() => null);

  const allow = seo?.robotsAllowPaths?.length ? seo.robotsAllowPaths : ["/"];
  const disallow = seo?.robotsDisallowPaths?.length
    ? seo.robotsDisallowPaths
    : ["/api/", "/admin/", "/dashboard/", "/settings/", "/chat"];

  const lines = ["User-agent: *", ...disallow.map((p) => `Disallow: ${p}`), ...allow.map((p) => `Allow: ${p}`)];

  if (seo?.robotsCustomRules?.trim()) {
    lines.push("", seo.robotsCustomRules.trim());
  }

  lines.push("", `Sitemap: ${base}/sitemap.xml`, "");
  const body = lines.join("\n");

  return new Response(body, {
    status: 200,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=3600",
    },
  });
};
