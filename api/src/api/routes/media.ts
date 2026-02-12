import { Hono } from "hono";

import type { Env } from "../../env";

export const mediaApi = new Hono<{ Bindings: Env }>();

function requireBucket(env: Env) {
  if (!env.BLOG_STORAGE) throw new Error("BLOG_STORAGE is not configured");
  return env.BLOG_STORAGE;
}

function getKeyFromPath(pathname: string) {
  if (!pathname.startsWith("/media/")) return null;
  const key = pathname.slice("/media/".length);
  if (!key) return null;
  try {
    return decodeURIComponent(key);
  } catch {
    return null;
  }
}

function isPublicMediaKey(key: string) {
  // Only expose uploaded assets; never expose blog drafts/published content paths.
  return key.startsWith("uploads/");
}

mediaApi.get("/media/*", async (c) => {
  const key = getKeyFromPath(c.req.path);
  if (!key) return c.text("Not Found", 404);
  if (!isPublicMediaKey(key)) return c.text("Not Found", 404);

  const bucket = requireBucket(c.env);
  const obj = await bucket.get(key);
  if (!obj) return c.text("Not Found", 404);

  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  if (obj.httpEtag) {
    headers.set("etag", obj.httpEtag);
  }
  headers.set("cache-control", "public, max-age=31536000, immutable");

  return new Response(obj.body, { headers });
});
