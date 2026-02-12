import { Hono } from "hono";
import { and, desc, eq } from "drizzle-orm";
import {
  BLOG_STATUS,
  blogTable,
  createDB
} from "@pkg/db";
import {
  defaultLocale,
  isLocale,
  type Locale
} from "@pkg/shared";

import type { Env } from "../../env";
import { getBlogContent } from "../lib/r2-blog";
import { getSeoConfigCached } from "../lib/seo-config";

export const blogPublicApi = new Hono<{ Bindings: Env }>();

function requireDB(env: Env) {
  if (!env.DB) throw new Error("DB not configured");
  return createDB({ DB: env.DB });
}

function asLocale(value: string | null | undefined) {
  const normalized = String(value ?? "").trim().toLowerCase();
  if (isLocale(normalized)) return normalized as Locale;
  return defaultLocale;
}

function resolveAuthor(author: unknown) {
  if (Array.isArray(author)) {
    return author[0] ?? null;
  }
  return author ?? null;
}

blogPublicApi.get("/api/blog/posts", async (c) => {
  try {
    const locale = asLocale(c.req.query("locale"));
    const limitRaw = Number.parseInt(c.req.query("limit") ?? "12", 10) || 12;
    const offsetRaw = Number.parseInt(c.req.query("offset") ?? "0", 10) || 0;
    const limit = Math.max(1, Math.min(100, limitRaw));
    const offset = Math.max(0, offsetRaw);

    const db = requireDB(c.env);
    const blogs = await db.query.blogTable.findMany({
      where: eq(blogTable.status, BLOG_STATUS.PUBLISHED),
      with: { translations: true, author: true },
      orderBy: [desc(blogTable.publishedAt), desc(blogTable.createdAt)],
      limit,
      offset
    });

    const posts = blogs
      .map((blog) => {
        const translation = blog.translations.find((item) => item.language === locale);
        if (!translation) return null;
        const author = resolveAuthor(blog.author) as
          | { firstName?: string | null; lastName?: string | null; email?: string | null }
          | null;
        return {
          id: blog.id,
          slug: blog.slug,
          language: translation.language,
          title: translation.title,
          excerpt: translation.excerpt ?? null,
          metaTitle: translation.metaTitle ?? null,
          metaDescription: translation.metaDescription ?? null,
          featuredImage: blog.featuredImage ?? null,
          publishedAt: blog.publishedAt ?? null,
          createdAt: blog.createdAt,
          author: author
            ? {
                firstName: author.firstName ?? null,
                lastName: author.lastName ?? null,
                email: author.email ?? null
              }
            : null
        };
      })
      .filter(Boolean);

    return c.json({
      locale,
      posts
    });
  } catch (error) {
    console.error("[blog] list failed:", error);
    return c.json({ error: "Failed to load blog posts" }, 500);
  }
});

blogPublicApi.get("/api/blog/posts/:slug", async (c) => {
  try {
    const slug = String(c.req.param("slug") ?? "").trim();
    if (!slug) return c.json({ error: "Not Found" }, 404);

    const locale = asLocale(c.req.query("locale"));
    const db = requireDB(c.env);
    const blog = await db.query.blogTable.findFirst({
      where: and(eq(blogTable.slug, slug), eq(blogTable.status, BLOG_STATUS.PUBLISHED)),
      with: { translations: true, author: true }
    });

    if (!blog) return c.json({ error: "Not Found" }, 404);
    const translation = blog.translations.find((item) => item.language === locale);
    if (!translation) return c.json({ error: "Not Found" }, 404);

    const content = (await getBlogContent({
      env: c.env,
      blogId: blog.id,
      language: translation.language,
      isDraft: false
    }).catch(() => null)) ?? "";

    const author = resolveAuthor(blog.author) as
      | { firstName?: string | null; lastName?: string | null; email?: string | null }
      | null;

    return c.json({
      post: {
        id: blog.id,
        slug: blog.slug,
        language: translation.language,
        title: translation.title,
        excerpt: translation.excerpt ?? null,
        metaTitle: translation.metaTitle ?? null,
        metaDescription: translation.metaDescription ?? null,
        featuredImage: blog.featuredImage ?? null,
        publishedAt: blog.publishedAt ?? null,
        createdAt: blog.createdAt,
        content,
        author: author
          ? {
              firstName: author.firstName ?? null,
              lastName: author.lastName ?? null,
              email: author.email ?? null
            }
          : null
      }
    });
  } catch (error) {
    console.error("[blog] detail failed:", error);
    return c.json({ error: "Failed to load blog detail" }, 500);
  }
});

blogPublicApi.get("/api/blog/preview", async (c) => {
  try {
    const token = String(c.req.query("token") ?? "").trim();
    if (!token) return c.json({ error: "Missing token" }, 400);
    if (!c.env.KV) return c.json({ error: "KV not configured" }, 500);

    const raw = await c.env.KV.get(`blog:preview:${token}`).catch(() => null);
    if (!raw) return c.json({ error: "Not Found" }, 404);

    let preview: { blogId?: string; language?: string };
    try {
      preview = JSON.parse(raw) as { blogId?: string; language?: string };
    } catch {
      return c.json({ error: "Not Found" }, 404);
    }

    const blogId = String(preview.blogId ?? "").trim();
    if (!blogId) return c.json({ error: "Not Found" }, 404);
    const fallbackLocale = asLocale(preview.language);
    const locale = asLocale(c.req.query("lang") ?? fallbackLocale);

    const db = requireDB(c.env);
    const blog = await db.query.blogTable.findFirst({
      where: eq(blogTable.id, blogId),
      with: { translations: true, author: true }
    });
    if (!blog) return c.json({ error: "Not Found" }, 404);

    const translation = blog.translations.find((item) => item.language === locale);
    if (!translation) return c.json({ error: "Not Found" }, 404);

    const content = (await getBlogContent({
      env: c.env,
      blogId: blog.id,
      language: translation.language,
      isDraft: true
    }).catch(() => null)) ?? "";

    const author = resolveAuthor(blog.author) as
      | { firstName?: string | null; lastName?: string | null; email?: string | null }
      | null;

    return c.json({
      isPublished: blog.status === BLOG_STATUS.PUBLISHED,
      post: {
        id: blog.id,
        slug: blog.slug,
        language: translation.language,
        title: translation.title,
        excerpt: translation.excerpt ?? null,
        metaTitle: translation.metaTitle ?? null,
        metaDescription: translation.metaDescription ?? null,
        content,
        author: author
          ? {
              firstName: author.firstName ?? null,
              lastName: author.lastName ?? null,
              email: author.email ?? null
            }
          : null
      }
    });
  } catch (error) {
    console.error("[blog] preview failed:", error);
    return c.json({ error: "Failed to load preview" }, 500);
  }
});

blogPublicApi.get("/api/blog/llms.txt", async (c) => {
  if (!c.env.BLOG_STORAGE) return c.text("BLOG_STORAGE not configured", 404);

  const object = await c.env.BLOG_STORAGE.get("llms/llms.txt").catch(() => null);
  if (!object) return c.text("llms.txt not found", 404);

  const headers = new Headers();
  headers.set("content-type", "text/plain; charset=utf-8");
  headers.set("cache-control", "public, max-age=300");
  if (object.httpEtag) {
    headers.set("etag", object.httpEtag);
  }

  return new Response(object.body, {
    status: 200,
    headers
  });
});

blogPublicApi.get("/api/blog/sitemap-data", async (c) => {
  try {
    const db = requireDB(c.env);
    const blogs = await db.query.blogTable.findMany({
      where: eq(blogTable.status, BLOG_STATUS.PUBLISHED),
      with: { translations: true },
      orderBy: [desc(blogTable.publishedAt), desc(blogTable.createdAt)],
      limit: 5000
    });

    const seo = await getSeoConfigCached({ env: c.env }).catch(() => null);

    return c.json({
      seo: {
        includePaths: seo?.sitemapIncludePaths?.length ? seo.sitemapIncludePaths : ["/"],
        excludePaths: seo?.sitemapExcludePaths?.length ? seo.sitemapExcludePaths : [],
        changefreq: seo?.sitemapChangeFreq || "weekly",
        priority: typeof seo?.sitemapPriority === "number" ? seo.sitemapPriority : 0.5
      },
      posts: blogs.map((blog) => ({
        slug: blog.slug,
        publishedAt: blog.publishedAt ?? null,
        updatedAt: blog.updatedAt,
        createdAt: blog.createdAt,
        translations: blog.translations.map((translation) => ({
          language: translation.language
        }))
      }))
    });
  } catch (error) {
    console.error("[blog] sitemap data failed:", error);
    return c.json({ error: "Failed to load sitemap data" }, 500);
  }
});
