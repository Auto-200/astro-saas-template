import { Hono } from "hono";
import { z } from "zod";
import { and, count, desc, eq, like } from "drizzle-orm";
import {
  BLOG_STATUS,
  blogTable,
  blogTranslationTable,
  createDB,
} from "@pkg/db";

import type { Env } from "../../env";
import { requireSession } from "../lib/require-session";
import { copyBlogContent, getBlogContent, getBlogR2Path, getBlogR2PathPrefix, uploadBlogContent } from "../lib/r2-blog";
import { createId } from "@paralleldrive/cuid2";
import { buildLocalizedPath, isLocale, type Locale } from "@pkg/shared";

const supportedLanguages = ["en", "zh", "ja"] as const;
const LanguageSchema = z.enum(supportedLanguages);

export const adminBlogApi = new Hono<{ Bindings: Env }>();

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

function slugifyLite(input: string) {
  return input
    .trim()
    .toLowerCase()
    .replace(/['"]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

async function bumpBlogVersion(env: Env) {
  try {
    if (!env.KV) return;
    const current = Number.parseInt((await env.KV.get("blog:version")) ?? "0", 10) || 0;
    await env.KV.put("blog:version", String(current + 1));
  } catch (e) {
    console.warn("[blog] failed to bump blog:version:", e);
  }
}

function requireBlogBucket(env: Env) {
  if (!env.BLOG_STORAGE) throw new Error("BLOG_STORAGE is not configured");
  return env.BLOG_STORAGE;
}

async function deleteR2Prefix(env: Env, prefix: string) {
  const bucket = requireBlogBucket(env);

  let cursor: string | undefined;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const list = await bucket.list({ prefix, cursor, limit: 1000 });
    const keys = list.objects.map((o) => o.key);
    if (keys.length) await bucket.delete(keys);
    if (!list.truncated) break;
    cursor = list.cursor;
    if (!cursor) break;
  }
}

adminBlogApi.get("/api/admin/blog/posts", async (c) => {
  const session = await requireSession(c);
  const err = requireAdmin(session);
  if (err) return err;

  const db = requireDB(c.env);
  const page = Math.max(1, Number.parseInt(c.req.query("page") ?? "1", 10) || 1);
  const pageSizeRaw = Number.parseInt(c.req.query("pageSize") ?? "50", 10) || 50;
  const pageSize = Math.max(1, Math.min(100, pageSizeRaw));
  const slugFilter = (c.req.query("slug") ?? "").trim();
  const where = slugFilter ? like(blogTable.slug, `%${slugFilter}%`) : undefined;

  const totalResult = where
    ? await db.select({ value: count() }).from(blogTable).where(where)
    : await db.select({ value: count() }).from(blogTable);
  const total = totalResult[0]?.value ?? 0;

  const blogs = await db.query.blogTable.findMany({
    orderBy: [desc(blogTable.createdAt)],
    with: { translations: true },
    where,
    limit: pageSize,
    offset: (page - 1) * pageSize,
  });

  return c.json({
    page,
    pageSize,
    total,
    posts: blogs.map((b) => ({
      id: b.id,
      slug: b.slug,
      status: b.status,
      publishedAt: b.publishedAt ?? null,
      defaultLanguage: b.defaultLanguage,
      availableLanguages: b.availableLanguages,
      featuredImage: b.featuredImage ?? null,
      adminNote: b.adminNote ?? null,
      translations: b.translations.map((t) => ({ id: t.id, language: t.language, title: t.title })),
    })),
  });
});

const createBlogSchema = z.object({
  slug: z.string().min(1).max(255),
  defaultLanguage: LanguageSchema.default("en"),
  categoryId: z.string().optional(),
});

adminBlogApi.post("/api/admin/blog/posts", async (c) => {
  const session = await requireSession(c);
  const err = requireAdmin(session);
  if (err) return err;

  const body = await c.req.json().catch(() => null);
  const parsed = createBlogSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "Invalid input" }, 400);

  const db = requireDB(c.env);
  const slug = slugifyLite(parsed.data.slug);
  const existing = await db.query.blogTable.findFirst({ where: eq(blogTable.slug, slug), columns: { id: true } });
  if (existing) return c.json({ error: "A blog post with this slug already exists" }, 409);

  const [blog] = await db
    .insert(blogTable)
    .values({
      slug,
      authorUserId: session.userId,
      status: BLOG_STATUS.DRAFT,
      r2PathPrefix: "",
      availableLanguages: [parsed.data.defaultLanguage],
      defaultLanguage: parsed.data.defaultLanguage,
      categoryId: parsed.data.categoryId,
    })
    .returning();

  if (!blog) return c.json({ error: "Failed to create blog post" }, 500);

  await db
    .update(blogTable)
    .set({ r2PathPrefix: getBlogR2PathPrefix(blog.id, false) })
    .where(eq(blogTable.id, blog.id));

  return c.json({ blogId: blog.id, slug: blog.slug });
});

adminBlogApi.get("/api/admin/blog/posts/:blogId", async (c) => {
  const session = await requireSession(c);
  const err = requireAdmin(session);
  if (err) return err;

  const blogId = c.req.param("blogId");
  const db = requireDB(c.env);

  const blog = await db.query.blogTable.findFirst({
    where: eq(blogTable.id, blogId),
    with: { translations: true },
  });
  if (!blog) return c.json({ error: "Blog not found" }, 404);

  return c.json({
    blog: {
      id: blog.id,
      slug: blog.slug,
      status: blog.status,
      publishedAt: blog.publishedAt ?? null,
      r2PathPrefix: blog.r2PathPrefix,
      availableLanguages: blog.availableLanguages,
      defaultLanguage: blog.defaultLanguage,
      featuredImage: blog.featuredImage ?? null,
      adminNote: blog.adminNote ?? null,
      categoryId: blog.categoryId ?? null,
      translations: blog.translations.map((t) => ({
        id: t.id,
        language: t.language,
        title: t.title,
        excerpt: t.excerpt ?? null,
        metaTitle: t.metaTitle ?? null,
        metaDescription: t.metaDescription ?? null,
        keywords: t.keywords ?? null,
        r2FilePath: t.r2FilePath,
        contentHash: t.contentHash ?? null,
      })),
    },
  });
});

const updateBlogSchema = z.object({
  slug: z.string().min(1).max(255).optional(),
  status: z.enum([BLOG_STATUS.DRAFT, BLOG_STATUS.PUBLISHED, BLOG_STATUS.ARCHIVED]).optional(),
  categoryId: z.string().optional().nullable(),
  featuredImage: z.string().optional().nullable(),
  adminNote: z.string().max(500).optional().nullable(),
  defaultLanguage: LanguageSchema.optional(),
});

adminBlogApi.put("/api/admin/blog/posts/:blogId", async (c) => {
  const session = await requireSession(c);
  const err = requireAdmin(session);
  if (err) return err;

  const blogId = c.req.param("blogId");
  const body = await c.req.json().catch(() => null);
  const parsed = updateBlogSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "Invalid input" }, 400);

  const db = requireDB(c.env);
  const blog = await db.query.blogTable.findFirst({ where: eq(blogTable.id, blogId) });
  if (!blog) return c.json({ error: "Blog not found" }, 404);

  const updates: Record<string, unknown> = {};

  if (parsed.data.slug) {
    const slug = slugifyLite(parsed.data.slug);
    const existing = await db.query.blogTable.findFirst({ where: eq(blogTable.slug, slug), columns: { id: true } });
    if (existing && existing.id !== blogId) return c.json({ error: "A blog post with this slug already exists" }, 409);
    updates.slug = slug;
  }

  if (parsed.data.status) {
    updates.status = parsed.data.status;
    updates.publishedAt = parsed.data.status === BLOG_STATUS.PUBLISHED ? new Date() : null;
  }

  if (parsed.data.categoryId !== undefined) updates.categoryId = parsed.data.categoryId;
  if (parsed.data.featuredImage !== undefined) updates.featuredImage = parsed.data.featuredImage;
  if (parsed.data.adminNote !== undefined) updates.adminNote = parsed.data.adminNote;
  if (parsed.data.defaultLanguage) updates.defaultLanguage = parsed.data.defaultLanguage;

  await db.update(blogTable).set({ ...updates, updatedAt: new Date() }).where(eq(blogTable.id, blogId));
  return c.json({ ok: true });
});

adminBlogApi.get("/api/admin/blog/posts/:blogId/translation/:lang", async (c) => {
  const session = await requireSession(c);
  const err = requireAdmin(session);
  if (err) return err;

  const blogId = c.req.param("blogId");
  const lang = LanguageSchema.safeParse(c.req.param("lang"));
  if (!lang.success) return c.json({ error: "Invalid language" }, 400);

  const db = requireDB(c.env);
  const translation = await db.query.blogTranslationTable.findFirst({
    where: and(eq(blogTranslationTable.blogId, blogId), eq(blogTranslationTable.language, lang.data)),
  });

  const content = await getBlogContent({ env: c.env, blogId, language: lang.data, isDraft: true }).catch(() => null);

  return c.json({
    translation: translation
      ? {
          id: translation.id,
          title: translation.title,
          excerpt: translation.excerpt ?? null,
          metaTitle: translation.metaTitle ?? null,
          metaDescription: translation.metaDescription ?? null,
          keywords: translation.keywords ?? null,
          r2FilePath: translation.r2FilePath,
          contentHash: translation.contentHash ?? null,
        }
      : null,
    content: content ?? "",
  });
});

const saveTranslationSchema = z.object({
  title: z.string().min(1).max(500),
  excerpt: z.string().max(1000).optional(),
  content: z.string(),
  metaTitle: z.string().max(255).optional(),
  metaDescription: z.string().max(500).optional(),
  keywords: z.string().max(500).optional(),
});

adminBlogApi.put("/api/admin/blog/posts/:blogId/translation/:lang", async (c) => {
  const session = await requireSession(c);
  const err = requireAdmin(session);
  if (err) return err;

  const blogId = c.req.param("blogId");
  const lang = LanguageSchema.safeParse(c.req.param("lang"));
  if (!lang.success) return c.json({ error: "Invalid language" }, 400);

  const body = await c.req.json().catch(() => null);
  const parsed = saveTranslationSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "Invalid input" }, 400);

  const db = requireDB(c.env);

  const { path, hash } = await uploadBlogContent({
    env: c.env,
    blogId,
    language: lang.data,
    content: parsed.data.content,
    isDraft: true,
  });

  const existing = await db.query.blogTranslationTable.findFirst({
    where: and(eq(blogTranslationTable.blogId, blogId), eq(blogTranslationTable.language, lang.data)),
  });

  if (existing) {
    await db
      .update(blogTranslationTable)
      .set({
        title: parsed.data.title,
        excerpt: parsed.data.excerpt,
        metaTitle: parsed.data.metaTitle,
        metaDescription: parsed.data.metaDescription,
        keywords: parsed.data.keywords,
        r2FilePath: path,
        contentHash: hash,
      })
      .where(eq(blogTranslationTable.id, existing.id));
  } else {
    await db.insert(blogTranslationTable).values({
      blogId,
      language: lang.data,
      title: parsed.data.title,
      excerpt: parsed.data.excerpt,
      metaTitle: parsed.data.metaTitle,
      metaDescription: parsed.data.metaDescription,
      keywords: parsed.data.keywords,
      r2FilePath: path,
      contentHash: hash,
    });

    const blog = await db.query.blogTable.findFirst({ where: eq(blogTable.id, blogId) });
    if (blog) {
      const langs = blog.availableLanguages || [];
      if (!langs.includes(lang.data)) {
        await db.update(blogTable).set({ availableLanguages: [...langs, lang.data] }).where(eq(blogTable.id, blogId));
      }
    }
  }

  return c.json({ ok: true, path, hash });
});

adminBlogApi.post("/api/admin/blog/posts/:blogId/publish", async (c) => {
  const session = await requireSession(c);
  const err = requireAdmin(session);
  if (err) return err;

  const blogId = c.req.param("blogId");
  const db = requireDB(c.env);
  const blog = await db.query.blogTable.findFirst({ where: eq(blogTable.id, blogId) });
  if (!blog) return c.json({ error: "Blog not found" }, 404);

  const languages = (blog.availableLanguages || []).filter((l) => supportedLanguages.includes(l as (typeof supportedLanguages)[number]));
  for (const language of languages) {
    await copyBlogContent({ env: c.env, blogId, language, fromDraftToPublished: true });
  }

  await db
    .update(blogTable)
    .set({ status: BLOG_STATUS.PUBLISHED, publishedAt: new Date(), updatedAt: new Date() })
    .where(eq(blogTable.id, blogId));

  await bumpBlogVersion(c.env);

  return c.json({ ok: true });
});

adminBlogApi.post("/api/admin/blog/posts/:blogId/unpublish", async (c) => {
  const session = await requireSession(c);
  const err = requireAdmin(session);
  if (err) return err;

  const blogId = c.req.param("blogId");
  const db = requireDB(c.env);
  const blog = await db.query.blogTable.findFirst({ where: eq(blogTable.id, blogId) });
  if (!blog) return c.json({ error: "Blog not found" }, 404);

  await db.update(blogTable).set({ status: BLOG_STATUS.DRAFT, publishedAt: null, updatedAt: new Date() }).where(eq(blogTable.id, blogId));
  await bumpBlogVersion(c.env);
  return c.json({ ok: true });
});

adminBlogApi.delete("/api/admin/blog/posts/:blogId", async (c) => {
  const session = await requireSession(c);
  const err = requireAdmin(session);
  if (err) return err;

  const blogId = c.req.param("blogId");
  const db = requireDB(c.env);
  const blog = await db.query.blogTable.findFirst({ where: eq(blogTable.id, blogId), with: { translations: true } });
  if (!blog) return c.json({ error: "Blog not found" }, 404);

  // Delete draft + published content in R2 (best-effort if bucket exists)
  try {
    await deleteR2Prefix(c.env, `drafts/${blogId}/`);
    await deleteR2Prefix(c.env, `published/${blogId}/`);
  } catch (e) {
    console.warn("[blog] failed to delete R2 content:", e);
  }

  // Delete DB rows
  await db.delete(blogTranslationTable).where(eq(blogTranslationTable.blogId, blogId));
  await db.delete(blogTable).where(eq(blogTable.id, blogId));

  await bumpBlogVersion(c.env);
  return c.json({ ok: true });
});

adminBlogApi.delete("/api/admin/blog/posts/:blogId/translation/:lang", async (c) => {
  const session = await requireSession(c);
  const err = requireAdmin(session);
  if (err) return err;

  const blogId = c.req.param("blogId");
  const lang = LanguageSchema.safeParse(c.req.param("lang"));
  if (!lang.success) return c.json({ error: "Invalid language" }, 400);

  const db = requireDB(c.env);
  const blog = await db.query.blogTable.findFirst({ where: eq(blogTable.id, blogId) });
  if (!blog) return c.json({ error: "Blog not found" }, 404);
  if (blog.defaultLanguage === lang.data) {
    return c.json({ error: "Cannot delete the default language translation" }, 400);
  }

  await db.delete(blogTranslationTable).where(and(eq(blogTranslationTable.blogId, blogId), eq(blogTranslationTable.language, lang.data)));

  const langs = (blog.availableLanguages || []).filter((l) => l !== lang.data);
  await db.update(blogTable).set({ availableLanguages: langs, updatedAt: new Date() }).where(eq(blogTable.id, blogId));

  try {
    const bucket = requireBlogBucket(c.env);
    await bucket.delete(getBlogR2Path(blogId, lang.data, true));
    await bucket.delete(getBlogR2Path(blogId, lang.data, false));
  } catch (e) {
    console.warn("[blog] failed to delete translation R2 content:", e);
  }

  await bumpBlogVersion(c.env);
  return c.json({ ok: true });
});

adminBlogApi.post("/api/admin/blog/posts/:blogId/preview-link", async (c) => {
  const session = await requireSession(c);
  const err = requireAdmin(session);
  if (err) return err;

  if (!c.env.KV) return c.json({ error: "KV not configured" }, 500);

  const blogId = c.req.param("blogId");
  const body = await c.req.json().catch(() => null);
  const parsed = z.object({ language: LanguageSchema.optional() }).safeParse(body);
  if (!parsed.success) return c.json({ error: "Invalid input" }, 400);

  const db = requireDB(c.env);
  const blog = await db.query.blogTable.findFirst({ where: eq(blogTable.id, blogId) });
  if (!blog) return c.json({ error: "Blog not found" }, 404);

  const language = parsed.data.language ?? (supportedLanguages.includes(blog.defaultLanguage as any) ? (blog.defaultLanguage as any) : "en");

  const token = createId();
  const ttlSeconds = 15 * 60;
  await c.env.KV.put(
    `blog:preview:${token}`,
    JSON.stringify({ blogId, language, createdAt: Date.now() }),
    { expirationTtl: ttlSeconds }
  );

  const origin = new URL(c.req.url).origin;
  const url = `${origin}/preview/blog?token=${encodeURIComponent(token)}&lang=${encodeURIComponent(language)}`;
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();

  return c.json({ ok: true, url, expiresAt });
});

adminBlogApi.post("/api/admin/blog/cache/clear", async (c) => {
  const session = await requireSession(c);
  const err = requireAdmin(session);
  if (err) return err;

  await bumpBlogVersion(c.env);
  return c.json({ ok: true });
});

adminBlogApi.post("/api/admin/blog/llms/generate", async (c) => {
  const session = await requireSession(c);
  const err = requireAdmin(session);
  if (err) return err;
  if (!c.env.DB) return c.json({ error: "DB not configured" }, 500);

  const bucket = requireBlogBucket(c.env);
  const db = requireDB(c.env);

  const blogs = await db.query.blogTable.findMany({
    where: eq(blogTable.status, BLOG_STATUS.PUBLISHED),
    with: { translations: true },
    orderBy: [desc(blogTable.publishedAt)],
    limit: 5000,
  });

  const origin = new URL(c.req.url).origin;
  const lines: string[] = [];
  lines.push(`# llms.txt`);
  lines.push(`site: ${origin}`);
  lines.push("");
  lines.push("## Blog");

  for (const blog of blogs) {
    for (const t of blog.translations) {
      const lang = String(t.language ?? "").toLowerCase();
      if (!isLocale(lang)) continue;
      if (!supportedLanguages.includes(lang as (typeof supportedLanguages)[number])) continue;
      const title = t.title || blog.slug;
      const url = `${origin}${buildLocalizedPath({ pathname: `/blog/${blog.slug}`, locale: lang as Locale })}`;
      lines.push(`- ${title} - ${url}`);
    }
  }

  lines.push("");

  const content = lines.join("\n");
  await bucket.put("llms/llms.txt", content, {
    httpMetadata: { contentType: "text/plain; charset=utf-8" },
    customMetadata: { generatedAt: new Date().toISOString() },
  });

  await bumpBlogVersion(c.env);
  return c.json({ ok: true });
});
