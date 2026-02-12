import React, { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { useT } from "../../../i18n/I18nProvider";
import {
  BUTTON_OUTLINE_CLASS,
  BUTTON_PRIMARY_CLASS,
  ERROR_BOX_CLASS,
  Page,
  STATUS_BOX_CLASS,
  classNames,
  useApiJson,
} from "../../adminShared";

type BlogPostRow = {
  id: string;
  slug: string;
  status: string;
  publishedAt: string | null;
  defaultLanguage: string;
  availableLanguages: string[];
  featuredImage: string | null;
  adminNote: string | null;
  translations: Array<{ id: string; language: string; title: string }>;
};

export function BlogListPage() {
  const t = useT();
  const apiJson = useApiJson();
  const [, setLocation] = useLocation();
  const [posts, setPosts] = useState<BlogPostRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [slugFilter, setSlugFilter] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [total, setTotal] = useState(0);

  const refresh = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("pageSize", String(pageSize));
      if (slugFilter.trim()) params.set("slug", slugFilter.trim());

      const data = await apiJson<{ posts: BlogPostRow[]; total?: number }>(`/api/admin/blog/posts?${params.toString()}`);
      setPosts(data.posts);
      setTotal(typeof data.total === "number" ? data.total : data.posts.length);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("admin.blog.loadFailed"));
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    refresh();
  }, []);

  useEffect(() => {
    refresh();
  }, [page, pageSize]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const statusLabel = (value: string) => {
    const raw = String(value ?? "").toLowerCase();
    if (raw === "draft") return t("admin.blog.status.draft");
    if (raw === "published") return t("admin.blog.status.published");
    if (raw === "archived") return t("admin.blog.status.archived");
    return value;
  };

  return (
    <Page title={t("admin.blog.title")}>
      <div className="flex items-center justify-between gap-4">
        <div className="text-sm text-muted-foreground">{t("admin.blog.description")}</div>
        <div className="flex flex-wrap items-center gap-2">
          <a className={BUTTON_OUTLINE_CLASS} href="/llms.txt" target="_blank" rel="noreferrer">
            {t("admin.blog.openLlms")}
          </a>
          <button
            className={BUTTON_OUTLINE_CLASS}
            onClick={async () => {
              setStatus(t("admin.blog.clearingCache"));
              try {
                await apiJson("/api/admin/blog/cache/clear", { method: "POST" });
                setStatus(t("admin.blog.cacheCleared"));
              } catch (e) {
                setStatus(e instanceof Error ? e.message : t("admin.blog.clearCacheFailed"));
              }
            }}
          >
            {t("admin.blog.clearCache")}
          </button>
          <button
            className={BUTTON_OUTLINE_CLASS}
            onClick={async () => {
              setStatus(t("admin.blog.generatingLlms"));
              try {
                await apiJson("/api/admin/blog/llms/generate", { method: "POST" });
                setStatus(t("admin.blog.llmsGenerated"));
              } catch (e) {
                setStatus(e instanceof Error ? e.message : t("admin.blog.generateLlmsFailed"));
              }
            }}
          >
            {t("admin.blog.generateLlms")}
          </button>
          <button className={BUTTON_PRIMARY_CLASS} onClick={() => setLocation("/blog/create")}>
            {t("admin.blog.createPost")}
          </button>
        </div>
      </div>

      {status ? <div className={classNames("mt-4", STATUS_BOX_CLASS)}>{status}</div> : null}
      {error ? <div className={classNames("mt-4", ERROR_BOX_CLASS)}>{error}</div> : null}

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <input
          className="h-10 w-64 rounded-md border border-input bg-background px-3 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          value={slugFilter}
          onChange={(e) => setSlugFilter(e.target.value)}
          placeholder={t("admin.blog.filterSlugPlaceholder")}
        />
        <select
          className="h-10 rounded-md border border-input bg-background px-3 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          value={String(pageSize)}
          onChange={(e) => {
            const next = Number.parseInt(e.target.value, 10) || 20;
            setPageSize(next);
            setPage(1);
          }}
        >
          <option value="10">{t("admin.blog.perPage", { count: 10 })}</option>
          <option value="20">{t("admin.blog.perPage", { count: 20 })}</option>
          <option value="50">{t("admin.blog.perPage", { count: 50 })}</option>
        </select>
        <button
          className={BUTTON_OUTLINE_CLASS}
          onClick={() => {
            if (page !== 1) setPage(1);
            else refresh();
          }}
        >
          {t("admin.blog.apply")}
        </button>
        <div className="text-sm text-muted-foreground">
          {t("admin.blog.pageSummary", { page, totalPages, total })}
        </div>
        <button
          className={classNames(BUTTON_OUTLINE_CLASS, "disabled:opacity-50")}
          disabled={page <= 1}
          onClick={() => setPage((p) => Math.max(1, p - 1))}
        >
          {t("common.prev")}
        </button>
        <button
          className={classNames(BUTTON_OUTLINE_CLASS, "disabled:opacity-50")}
          disabled={page >= totalPages}
          onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
        >
          {t("common.next")}
        </button>
      </div>

      <div className="mt-6 overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted/40 text-xs uppercase text-muted-foreground">
            <tr>
              <th className="px-4 py-3">{t("admin.blog.columns.slug")}</th>
              <th className="px-4 py-3">{t("admin.blog.columns.status")}</th>
              <th className="px-4 py-3">{t("admin.blog.columns.languages")}</th>
              <th className="px-4 py-3">{t("admin.blog.columns.published")}</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody className="text-foreground">
            {isLoading ? (
              <tr>
                <td className="px-4 py-4 text-muted-foreground" colSpan={5}>
                  {t("common.loading")}
                </td>
              </tr>
            ) : posts.length ? (
              posts.map((p) => (
                <tr key={p.id} className="border-t border-border">
                  <td className="px-4 py-3 font-mono text-xs">{p.slug}</td>
                  <td className="px-4 py-3">{statusLabel(p.status)}</td>
                  <td className="px-4 py-3">{(p.availableLanguages || []).join(", ")}</td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {p.publishedAt ? new Date(p.publishedAt).toLocaleString() : "-"}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex items-center justify-end gap-3">
                      <button
                        className="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
                        onClick={() => setLocation(`/blog/${encodeURIComponent(p.id)}/edit`)}
                      >
                        {t("admin.blog.edit")}
                      </button>
                      <button
                        className="text-sm text-destructive underline underline-offset-4 hover:opacity-90"
                        onClick={async () => {
                          if (!confirm(t("admin.blog.deleteConfirm", { slug: p.slug }))) return;
                          setStatus(t("admin.blog.deleting"));
                          try {
                            await apiJson(`/api/admin/blog/posts/${encodeURIComponent(p.id)}`, { method: "DELETE" });
                            setStatus(t("admin.blog.deleted"));
                            await refresh();
                          } catch (e) {
                            setStatus(e instanceof Error ? e.message : t("admin.blog.deleteFailed"));
                          }
                        }}
                      >
                        {t("common.delete")}
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td className="px-4 py-4 text-muted-foreground" colSpan={5}>
                  {t("admin.blog.none")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <button className={classNames("mt-4", BUTTON_OUTLINE_CLASS)} onClick={() => refresh()}>
        {t("common.refresh")}
      </button>
    </Page>
  );
}

