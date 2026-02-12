import { Hono } from "hono";
import { z } from "zod";
import { createId } from "@paralleldrive/cuid2";

import type { Env } from "../../env";
import { requireSession } from "../lib/require-session";

export const adminMediaApi = new Hono<{ Bindings: Env }>();

function requireAdmin(session: Awaited<ReturnType<typeof requireSession>>) {
  if (session.user.role !== "admin") {
    return new Response(JSON.stringify({ error: "Admin access required" }), {
      status: 403,
      headers: { "content-type": "application/json" },
    });
  }
  return null;
}

function requireBucket(env: Env) {
  if (!env.BLOG_STORAGE) throw new Error("BLOG_STORAGE is not configured");
  return env.BLOG_STORAGE;
}

function extFromFilename(name: string) {
  const lower = name.toLowerCase();
  const match = lower.match(/\.([a-z0-9]{1,10})$/);
  if (!match) return "";
  const ext = match[1]!;
  if (!["png", "jpg", "jpeg", "gif", "webp", "svg", "avif"].includes(ext)) return "";
  return "." + ext;
}

function contentTypeFallback(ext: string) {
  switch (ext) {
    case ".png":
      return "image/png";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".gif":
      return "image/gif";
    case ".webp":
      return "image/webp";
    case ".svg":
      return "image/svg+xml";
    case ".avif":
      return "image/avif";
    default:
      return "application/octet-stream";
  }
}

adminMediaApi.get("/api/admin/media", async (c) => {
  const session = await requireSession(c);
  const err = requireAdmin(session);
  if (err) return err;

  const cursor = c.req.query("cursor") ?? undefined;
  const prefix = c.req.query("prefix") ?? "uploads/";
  if (!prefix.startsWith("uploads/")) return c.json({ error: "Invalid prefix" }, 400);

  const bucket = requireBucket(c.env);
  const listed = await bucket.list({ prefix, cursor, limit: 50 });
  const nextCursor = "cursor" in listed ? (listed as unknown as { cursor?: string }).cursor ?? null : null;

  return c.json({
    objects: listed.objects.map((o) => ({
      key: o.key,
      size: o.size,
      uploaded: o.uploaded?.toISOString?.() ?? null,
      url: `/media/${encodeURIComponent(o.key)}`,
    })),
    truncated: listed.truncated,
    cursor: nextCursor,
  });
});

adminMediaApi.post("/api/admin/media/upload", async (c) => {
  const session = await requireSession(c);
  const err = requireAdmin(session);
  if (err) return err;

  const bucket = requireBucket(c.env);
  const form = await c.req.formData().catch(() => null);
  if (!form) return c.json({ error: "Invalid form" }, 400);

  const file = form.get("file");
  if (!(file instanceof File)) return c.json({ error: "Missing file" }, 400);

  const folder = String(form.get("folder") ?? "").trim();
  if (folder && !/^[a-z0-9/_-]{1,60}$/i.test(folder)) return c.json({ error: "Invalid folder" }, 400);

  const now = new Date();
  const y = String(now.getUTCFullYear());
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const ext = extFromFilename(file.name);
  const id = createId();
  const key = `uploads/${folder ? `${folder}/` : ""}${y}/${m}/${id}${ext}`;

  const contentType = file.type || contentTypeFallback(ext);
  const bytes = new Uint8Array(await file.arrayBuffer());
  await bucket.put(key, bytes, {
    httpMetadata: { contentType },
    customMetadata: {
      originalName: file.name,
      uploadedBy: session.userId,
      uploadedAt: new Date().toISOString(),
    },
  });

  return c.json({ key, url: `/media/${encodeURIComponent(key)}` });
});

const deleteSchema = z.object({ key: z.string().min(1) });

adminMediaApi.delete("/api/admin/media", async (c) => {
  const session = await requireSession(c);
  const err = requireAdmin(session);
  if (err) return err;

  const body = await c.req.json().catch(() => null);
  const parsed = deleteSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "Invalid input" }, 400);

  if (!parsed.data.key.startsWith("uploads/")) return c.json({ error: "Invalid key" }, 400);
  const bucket = requireBucket(c.env);
  await bucket.delete(parsed.data.key);
  return c.json({ ok: true });
});
