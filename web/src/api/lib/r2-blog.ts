import type { Env } from "../../env";

export function getBlogR2Path(blogId: string, language: string, isDraft = false) {
  const prefix = isDraft ? "drafts" : "published";
  return `${prefix}/${blogId}/${language}.mdx`;
}

export function getBlogR2PathPrefix(blogId: string, isDraft = false) {
  const prefix = isDraft ? "drafts" : "published";
  return `${prefix}/${blogId}`;
}

export async function calculateContentHash(content: string) {
  const data = new TextEncoder().encode(content);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function requireBlogBucket(env: Env) {
  if (!env.BLOG_STORAGE) throw new Error("BLOG_STORAGE is not configured");
  return env.BLOG_STORAGE;
}

export async function uploadBlogContent(params: { env: Env; blogId: string; language: string; content: string; isDraft?: boolean }) {
  const bucket = requireBlogBucket(params.env);
  const path = getBlogR2Path(params.blogId, params.language, params.isDraft ?? false);
  const hash = await calculateContentHash(params.content);

  await bucket.put(path, params.content, {
    httpMetadata: { contentType: "text/markdown" },
    customMetadata: {
      blogId: params.blogId,
      language: params.language,
      contentHash: hash,
      uploadedAt: new Date().toISOString(),
    },
  });

  return { path, hash };
}

export async function getBlogContent(params: { env: Env; blogId: string; language: string; isDraft?: boolean }) {
  const bucket = requireBlogBucket(params.env);
  const path = getBlogR2Path(params.blogId, params.language, params.isDraft ?? false);
  const object = await bucket.get(path);
  if (!object) return null;
  return await object.text();
}

export async function copyBlogContent(params: { env: Env; blogId: string; language: string; fromDraftToPublished?: boolean }) {
  const fromDraft = params.fromDraftToPublished ?? true;
  const sourcePath = getBlogR2Path(params.blogId, params.language, fromDraft);
  const targetPath = getBlogR2Path(params.blogId, params.language, !fromDraft);
  const bucket = requireBlogBucket(params.env);

  const object = await bucket.get(sourcePath);
  if (!object) return null;
  const content = await object.text();

  await bucket.put(targetPath, content, {
    httpMetadata: { contentType: "text/markdown" },
    customMetadata: {
      blogId: params.blogId,
      language: params.language,
      copiedAt: new Date().toISOString(),
      source: sourcePath,
    },
  });

  return { sourcePath, targetPath };
}

