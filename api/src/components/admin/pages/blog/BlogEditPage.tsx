import React, { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { buildLocalizedPath, locales, type Locale } from "@pkg/shared";
import { renderMarkdownToHtml } from "../../../../lib/markdown";
import { useT } from "../../../i18n/I18nProvider";
import {
  BUTTON_DESTRUCTIVE_CLASS,
  BUTTON_OUTLINE_CLASS,
  BUTTON_PRIMARY_CLASS,
  CARD_CLASS,
  ERROR_BOX_CLASS,
  INPUT_CLASS,
  MediaPicker,
  Modal,
  Page,
  SELECT_CLASS,
  STATUS_BOX_CLASS,
  TEXTAREA_CLASS,
  classNames,
  useApiJson,
} from "../../adminShared";

type BlogDetail = {
  id: string;
  slug: string;
  status: string;
  publishedAt: string | null;
  availableLanguages: string[];
  defaultLanguage: string;
  featuredImage: string | null;
  adminNote: string | null;
  translations: Array<{
    id: string;
    language: string;
    title: string;
    excerpt: string | null;
    metaTitle: string | null;
    metaDescription: string | null;
    keywords: string | null;
    r2FilePath: string;
    contentHash: string | null;
  }>;
};

type TranslationPayload = {
  translation: null | {
    id: string;
    title: string;
    excerpt: string | null;
    metaTitle: string | null;
    metaDescription: string | null;
    keywords: string | null;
    r2FilePath: string;
    contentHash: string | null;
  };
  content: string;
};

export function BlogEditPage({ blogId }: { blogId: string }) {
  const t = useT();
  const apiJson = useApiJson();
  const [, setLocation] = useLocation();
  const [blog, setBlog] = useState<BlogDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSavingMeta, setIsSavingMeta] = useState(false);

  const [activeLang, setActiveLang] = useState<Locale>("en");
  const [translation, setTranslation] = useState<TranslationPayload | null>(null);
  const [isLoadingTranslation, setIsLoadingTranslation] = useState(false);

  const [showPreview, setShowPreview] = useState(false);
  const [showMedia, setShowMedia] = useState(false);
  const [previewLink, setPreviewLink] = useState<string | null>(null);

  const contentRef = useRef<HTMLTextAreaElement | null>(null);

  const loadBlog = async () => {
    setError(null);
    try {
      const data = await apiJson<{ blog: BlogDetail }>(`/api/admin/blog/posts/${encodeURIComponent(blogId)}`);
      setBlog(data.blog);
      const preferred = String(data.blog.defaultLanguage ?? "").toLowerCase();
      setActiveLang(locales.includes(preferred as Locale) ? (preferred as Locale) : "en");
    } catch (e) {
      setError(e instanceof Error ? e.message : t("admin.blog.loadBlogFailed"));
    }
  };

  const loadTranslation = async (lang: Locale) => {
    setIsLoadingTranslation(true);
    setError(null);
    try {
      const data = await apiJson<TranslationPayload>(`/api/admin/blog/posts/${encodeURIComponent(blogId)}/translation/${lang}`);
      setTranslation(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("admin.blog.loadTranslationFailed"));
      setTranslation(null);
    } finally {
      setIsLoadingTranslation(false);
    }
  };

  useEffect(() => {
    loadBlog();
  }, [blogId]);

  useEffect(() => {
    loadTranslation(activeLang);
  }, [activeLang]);

  const translationFields = translation?.translation;

  const [title, setTitle] = useState("");
  const [excerpt, setExcerpt] = useState("");
  const [metaTitle, setMetaTitle] = useState("");
  const [metaDescription, setMetaDescription] = useState("");
  const [keywords, setKeywords] = useState("");
  const [content, setContent] = useState("");

  useEffect(() => {
    setTitle(translationFields?.title ?? "");
    setExcerpt(translationFields?.excerpt ?? "");
    setMetaTitle(translationFields?.metaTitle ?? "");
    setMetaDescription(translationFields?.metaDescription ?? "");
    setKeywords(translationFields?.keywords ?? "");
    setContent(translation?.content ?? "");
  }, [translationFields?.id, translation?.content]);

  const [statusText, setStatusText] = useState<string | null>(null);
  const [isSavingTranslation, setIsSavingTranslation] = useState(false);

  if (!blog) {
    return (
      <Page title={t("admin.blog.editTitle")}>
        {error ? (
          <div className={ERROR_BOX_CLASS}>{error}</div>
        ) : (
          <div className="text-sm text-muted-foreground">{t("common.loading")}</div>
        )}
        <button
          className="mt-4 text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
          onClick={() => setLocation("/blog")}
        >
          {t("common.back")}
        </button>
      </Page>
    );
  }

  const previewHtml = renderMarkdownToHtml(content || "");
  const previewDoc = `<!doctype html><html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><style>
    body{font-family:ui-sans-serif,system-ui,-apple-system,Segoe UI,Roboto,Arial; padding:24px; line-height:1.6;}
    pre{background:#0b1220;color:#e2e8f0;padding:12px;border-radius:10px;overflow:auto;}
    code{font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;}
    img{max-width:100%;border-radius:12px;}
    a{color:#2563eb;}
  </style></head><body>${previewHtml}</body></html>`;

  const statusLabel = (value: string) => {
    const raw = String(value ?? "").toLowerCase();
    if (raw === "draft") return t("admin.blog.status.draft");
    if (raw === "published") return t("admin.blog.status.published");
    if (raw === "archived") return t("admin.blog.status.archived");
    return value;
  };

  return (
    <Page title={t("admin.blog.editTitle")}>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="text-sm text-muted-foreground">
          {t("admin.blog.labels.slug")}: <span className="font-mono text-xs text-foreground">{blog.slug}</span> ·{" "}
          {t("admin.blog.labels.status")}: <span className="text-foreground">{statusLabel(blog.status)}</span>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {locales
            .filter((l) => (blog.availableLanguages ?? []).map((x) => String(x).toLowerCase()).includes(l))
            .map((l) => (
              <a
                key={l}
                className="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
                href={buildLocalizedPath({ pathname: `/blog/${encodeURIComponent(blog.slug)}`, locale: l })}
                target="_blank"
                rel="noreferrer"
              >
                {t("admin.blog.viewLocale", { locale: l })}
              </a>
            ))}
          <button
            className={BUTTON_OUTLINE_CLASS}
            onClick={async () => {
              setStatusText(t("admin.blog.generatingPreviewLink"));
              try {
                const res = await apiJson<{ url: string; expiresAt: string }>(`/api/admin/blog/posts/${encodeURIComponent(blogId)}/preview-link`, {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ language: activeLang }),
                });
                setPreviewLink(res.url);
                await navigator.clipboard.writeText(res.url).catch(() => {});
                setStatusText(t("admin.blog.previewLinkCopied", { expiresAt: new Date(res.expiresAt).toLocaleString() }));
              } catch (e) {
                setStatusText(e instanceof Error ? e.message : t("admin.blog.previewLinkFailed"));
              }
            }}
          >
            {t("admin.blog.previewLink")}
          </button>
          <button className={BUTTON_OUTLINE_CLASS} onClick={() => setShowPreview(true)}>
            {t("admin.blog.preview")}
          </button>
          {blog.status === "published" ? (
            <button
              className={BUTTON_OUTLINE_CLASS}
              onClick={async () => {
                setStatusText(t("admin.blog.unpublishing"));
                try {
                  await apiJson(`/api/admin/blog/posts/${encodeURIComponent(blogId)}/unpublish`, { method: "POST" });
                  setStatusText(t("admin.blog.unpublished"));
                  await loadBlog();
                } catch (e) {
                  setStatusText(e instanceof Error ? e.message : t("admin.blog.unpublishFailed"));
                }
              }}
            >
              {t("admin.blog.unpublish")}
            </button>
          ) : (
            <button
              className={BUTTON_PRIMARY_CLASS}
              onClick={async () => {
                setStatusText(t("admin.blog.publishing"));
                try {
                  await apiJson(`/api/admin/blog/posts/${encodeURIComponent(blogId)}/publish`, { method: "POST" });
                  setStatusText(t("admin.blog.published"));
                  await loadBlog();
                } catch (e) {
                  setStatusText(e instanceof Error ? e.message : t("admin.blog.publishFailed"));
                }
              }}
            >
              {t("admin.blog.publish")}
            </button>
          )}
          <button
            className={BUTTON_DESTRUCTIVE_CLASS}
            onClick={async () => {
              if (!confirm(t("admin.blog.deleteConfirm", { slug: blog.slug }))) return;
              setStatusText(t("admin.blog.deleting"));
              try {
                await apiJson(`/api/admin/blog/posts/${encodeURIComponent(blogId)}`, { method: "DELETE" });
                setStatusText(t("admin.blog.deleted"));
                setLocation("/blog");
              } catch (e) {
                setStatusText(e instanceof Error ? e.message : t("admin.blog.deleteFailed"));
              }
            }}
          >
            {t("common.delete")}
          </button>
        </div>
      </div>

      {statusText ? <div className={classNames("mt-4", STATUS_BOX_CLASS)}>{statusText}</div> : null}
      {previewLink ? (
        <div className="mt-3 text-sm text-muted-foreground">
          {t("admin.blog.labels.previewUrl")}:{" "}
          <a className="underline underline-offset-4 hover:text-foreground" href={previewLink} target="_blank" rel="noreferrer">
            {previewLink}
          </a>
        </div>
      ) : null}
      {error ? <div className={classNames("mt-4", ERROR_BOX_CLASS)}>{error}</div> : null}

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <div className={classNames(CARD_CLASS, "lg:col-span-1")}>
          <div className="text-sm font-semibold">{t("admin.blog.postSettings")}</div>
          <div className="mt-4 grid gap-3">
            <label className="text-xs font-semibold">{t("admin.blog.slugLabel")}</label>
            <input className={INPUT_CLASS} value={blog.slug} onChange={(e) => setBlog({ ...blog, slug: e.target.value })} />

            <label className="text-xs font-semibold">{t("admin.blog.defaultLanguageLabel")}</label>
            <select
              className={SELECT_CLASS}
              value={blog.defaultLanguage}
              onChange={(e) => setBlog({ ...blog, defaultLanguage: e.target.value })}
            >
              {locales.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>

            <label className="text-xs font-semibold">{t("admin.blog.statusLabel")}</label>
            <select className={SELECT_CLASS} value={blog.status} onChange={(e) => setBlog({ ...blog, status: e.target.value })}>
              <option value="draft">{t("admin.blog.status.draft")}</option>
              <option value="published">{t("admin.blog.status.published")}</option>
              <option value="archived">{t("admin.blog.status.archived")}</option>
            </select>

            <label className="text-xs font-semibold">{t("admin.blog.featuredImageLabel")}</label>
            <div className="flex gap-2">
              <input
                className={INPUT_CLASS}
                value={blog.featuredImage ?? ""}
                onChange={(e) => setBlog({ ...blog, featuredImage: e.target.value || null })}
                placeholder={t("admin.blog.featuredImagePlaceholder")}
              />
              <button className={BUTTON_OUTLINE_CLASS} onClick={() => setShowMedia(true)}>
                {t("admin.blog.pick")}
              </button>
            </div>

            <label className="text-xs font-semibold">{t("admin.blog.adminNoteLabel")}</label>
            <textarea
              className={TEXTAREA_CLASS}
              value={blog.adminNote ?? ""}
              onChange={(e) => setBlog({ ...blog, adminNote: e.target.value || null })}
              rows={3}
            />

            <div className="mt-2 flex gap-3">
              <button
                className={classNames(BUTTON_OUTLINE_CLASS, "disabled:opacity-50")}
                onClick={() => setLocation("/blog")}
                disabled={isSavingMeta}
              >
                {t("common.back")}
              </button>
              <button
                className={classNames(BUTTON_PRIMARY_CLASS, "disabled:opacity-50")}
                disabled={isSavingMeta}
                onClick={async () => {
                  setIsSavingMeta(true);
                  setError(null);
                  try {
                    await apiJson(`/api/admin/blog/posts/${encodeURIComponent(blogId)}`, {
                      method: "PUT",
                      headers: { "content-type": "application/json" },
                      body: JSON.stringify({
                        slug: blog.slug,
                        status: blog.status,
                        defaultLanguage: blog.defaultLanguage,
                        featuredImage: blog.featuredImage,
                        adminNote: blog.adminNote,
                      }),
                    });
                    await loadBlog();
                  } catch (e) {
                    setError(e instanceof Error ? e.message : t("admin.blog.saveSettingsFailed"));
                  } finally {
                    setIsSavingMeta(false);
                  }
                }}
              >
                {isSavingMeta ? t("common.saving") : t("admin.blog.saveSettings")}
              </button>
            </div>
          </div>
        </div>

        <div className={classNames(CARD_CLASS, "lg:col-span-2")}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm font-semibold">{t("admin.blog.translationTitle")}</div>
            <div className="flex items-center gap-2">
              {locales.map((l) => (
                <button
                  key={l}
                  className={classNames(
                    "inline-flex h-9 items-center justify-center rounded-md px-3 text-sm font-medium transition",
                    activeLang === l
                      ? "bg-accent text-accent-foreground"
                      : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                  )}
                  onClick={() => setActiveLang(l)}
                >
                  {l}
                </button>
              ))}
              <button className={BUTTON_OUTLINE_CLASS} onClick={() => setShowMedia(true)}>
                {t("admin.blog.insertImage")}
              </button>
              <button
                className={BUTTON_DESTRUCTIVE_CLASS}
                onClick={async () => {
                  if (!confirm(t("admin.blog.deleteTranslationConfirm", { locale: activeLang }))) return;
                  setStatusText(t("admin.blog.deletingTranslation"));
                  try {
                    await apiJson(`/api/admin/blog/posts/${encodeURIComponent(blogId)}/translation/${activeLang}`, { method: "DELETE" });
                    setStatusText(t("admin.blog.translationDeleted"));
                    await loadBlog();
                    await loadTranslation(activeLang);
                  } catch (e) {
                    setStatusText(e instanceof Error ? e.message : t("admin.blog.deleteFailed"));
                  }
                }}
              >
                {t("admin.blog.deleteTranslation")}
              </button>
            </div>
          </div>

          {isLoadingTranslation ? <div className="mt-4 text-sm text-muted-foreground">{t("admin.blog.loadingTranslation")}</div> : null}

          <div className="mt-4 grid gap-3">
            <label className="text-xs font-semibold">{t("admin.blog.fields.title")}</label>
            <input className={INPUT_CLASS} value={title} onChange={(e) => setTitle(e.target.value)} />

            <label className="text-xs font-semibold">{t("admin.blog.fields.excerpt")}</label>
            <textarea className={TEXTAREA_CLASS} value={excerpt} onChange={(e) => setExcerpt(e.target.value)} rows={3} />

            <label className="text-xs font-semibold">{t("admin.blog.fields.content")}</label>
            <textarea
              ref={contentRef}
              className="min-h-[320px] w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-xs shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              value={content}
              onChange={(e) => setContent(e.target.value)}
            />

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="text-xs font-semibold">{t("admin.blog.fields.metaTitle")}</label>
                <input className={classNames("mt-1", INPUT_CLASS)} value={metaTitle} onChange={(e) => setMetaTitle(e.target.value)} />
              </div>
              <div>
                <label className="text-xs font-semibold">{t("admin.blog.fields.keywords")}</label>
                <input
                  className={classNames("mt-1", INPUT_CLASS)}
                  value={keywords}
                  onChange={(e) => setKeywords(e.target.value)}
                  placeholder={t("admin.blog.fields.keywordsPlaceholder")}
                />
              </div>
            </div>

            <label className="text-xs font-semibold">{t("admin.blog.fields.metaDescription")}</label>
            <textarea className={TEXTAREA_CLASS} value={metaDescription} onChange={(e) => setMetaDescription(e.target.value)} rows={3} />

            <div className="mt-2 flex flex-wrap items-center gap-3">
              <button className={BUTTON_OUTLINE_CLASS} onClick={() => setShowPreview(true)}>
                {t("admin.blog.preview")}
              </button>
              <button
                className={classNames(BUTTON_PRIMARY_CLASS, "disabled:opacity-50")}
                disabled={isSavingTranslation}
                onClick={async () => {
                  setIsSavingTranslation(true);
                  setStatusText(t("common.saving"));
                  setError(null);
                  try {
                    await apiJson(`/api/admin/blog/posts/${encodeURIComponent(blogId)}/translation/${activeLang}`, {
                      method: "PUT",
                      headers: { "content-type": "application/json" },
                      body: JSON.stringify({
                        title,
                        excerpt,
                        content,
                        metaTitle,
                        metaDescription,
                        keywords,
                      }),
                    });
                    setStatusText(t("common.saved"));
                    await loadBlog();
                    await loadTranslation(activeLang);
                  } catch (e) {
                    setStatusText(null);
                    setError(e instanceof Error ? e.message : t("admin.blog.saveFailed"));
                  } finally {
                    setIsSavingTranslation(false);
                  }
                }}
              >
                {isSavingTranslation ? t("common.saving") : t("admin.blog.saveTranslation")}
              </button>
            </div>
          </div>
        </div>
      </div>

      {showPreview ? (
        <Modal title={t("admin.blog.previewModalTitle", { locale: activeLang })} onClose={() => setShowPreview(false)}>
          <iframe className="h-[70vh] w-full rounded-xl border border-border bg-background" sandbox="" srcDoc={previewDoc} />
        </Modal>
      ) : null}

      {showMedia ? (
        <MediaPicker
          onClose={() => setShowMedia(false)}
          onPick={(url) => {
            setShowMedia(false);
            const textarea = contentRef.current;
            if (!textarea) return;
            const insert = `\n\n![](${url})\n\n`;
            const start = textarea.selectionStart ?? content.length;
            const end = textarea.selectionEnd ?? content.length;
            const next = content.slice(0, start) + insert + content.slice(end);
            setContent(next);
            requestAnimationFrame(() => {
              textarea.focus();
              const pos = start + insert.length;
              textarea.setSelectionRange(pos, pos);
            });
          }}
        />
      ) : null}
    </Page>
  );
}

