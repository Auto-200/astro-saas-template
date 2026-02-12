import React, { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import { useT } from "../i18n/I18nProvider";

function useApiJson() {
  const t = useT();
  return async function apiJson<T>(input: string, init?: RequestInit): Promise<T> {
    const res = await fetch(input, { credentials: "include", ...init });
    const data = (await res.json().catch(() => null)) as unknown;
    if (!res.ok) {
      const errorMessage =
        typeof data === "object" && data && "error" in data && typeof (data as any).error === "string"
          ? (data as any).error
          : t("errors.requestFailed", { status: res.status });
      throw new Error(errorMessage);
    }
    return data as T;
  };
}

function classNames(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

type UserRow = {
  id: string;
  email: string | null;
  name: string | null;
  role: string;
  status: "active" | "inactive";
  createdAt: string;
};

export function UsersListPage() {
  const t = useT();
  const apiJson = useApiJson();
  const [, setLocation] = useLocation();
  const [email, setEmail] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [rows, setRows] = useState<UserRow[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const query = useMemo(() => {
    const sp = new URLSearchParams();
    sp.set("page", String(page));
    sp.set("pageSize", String(pageSize));
    if (email.trim()) sp.set("email", email.trim());
    return sp.toString();
  }, [email, page, pageSize]);

  useEffect(() => {
    (async () => {
      setIsLoading(true);
      setError(null);
      try {
        const data = await apiJson<{ users: UserRow[]; totalPages: number; totalCount: number }>(`/api/admin/users?${query}`);
        setRows(data.users);
        setTotalPages(data.totalPages || 1);
        setTotalCount(data.totalCount || 0);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Failed to load users");
        setRows([]);
        setTotalPages(1);
        setTotalCount(0);
      } finally {
        setIsLoading(false);
      }
    })();
  }, [query]);

  return (
    <div className="px-6 py-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold">{t("admin.users.title")}</h1>
          <div className="mt-1 text-sm text-muted-foreground">
            {isLoading ? t("common.loading") : t("admin.users.count", { count: totalCount })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <input
            className="h-10 w-64 rounded-md border border-input bg-background px-3 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            placeholder={t("admin.users.filterEmailPlaceholder")}
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setPage(1);
            }}
          />
          <select
            className="h-10 rounded-md border border-input bg-background px-2 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            value={pageSize}
            onChange={(e) => {
              setPageSize(Number(e.target.value) || 10);
              setPage(1);
            }}
          >
            {[10, 20, 50].map((n) => (
              <option key={n} value={n}>
                {t("admin.users.perPage", { count: n })}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error ? (
        <div className="mt-4 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </div>
      ) : null}

      <div className="mt-6 overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted/40 text-xs uppercase text-muted-foreground">
            <tr>
              <th className="px-4 py-3">{t("admin.users.columns.email")}</th>
              <th className="px-4 py-3">{t("admin.users.columns.name")}</th>
              <th className="px-4 py-3">{t("admin.users.columns.role")}</th>
              <th className="px-4 py-3">{t("admin.users.columns.status")}</th>
              <th className="px-4 py-3">{t("admin.users.columns.created")}</th>
            </tr>
          </thead>
          <tbody className="text-foreground">
            {isLoading ? (
              <tr>
                <td className="px-4 py-4 text-muted-foreground" colSpan={5}>
                  {t("common.loading")}
                </td>
              </tr>
            ) : rows.length ? (
              rows.map((u) => (
                <tr
                  key={u.id}
                  className="cursor-pointer border-t border-border hover:bg-muted/40"
                  onClick={() => setLocation(`/users/${encodeURIComponent(u.id)}`)}
                >
                  <td className="px-4 py-3">{u.email ?? "-"}</td>
                  <td className="px-4 py-3">{u.name ?? "-"}</td>
                  <td className="px-4 py-3">{u.role}</td>
                  <td className="px-4 py-3">
                    <span
                      className={classNames(
                        "rounded-full px-2 py-0.5 text-xs",
                        u.status === "active"
                          ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                          : "bg-muted text-muted-foreground"
                      )}
                    >
                      {u.status === "active" ? t("admin.users.status.active") : t("admin.users.status.inactive")}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {u.createdAt ? new Date(u.createdAt).toLocaleString() : "-"}
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td className="px-4 py-4 text-muted-foreground" colSpan={5}>
                  {t("admin.users.none")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="mt-4 flex items-center gap-3">
        <button
          className="inline-flex h-9 items-center justify-center rounded-md border border-input bg-background px-3 text-sm shadow-sm transition hover:bg-accent hover:text-accent-foreground disabled:opacity-50"
          disabled={page <= 1}
          onClick={() => setPage((p) => Math.max(1, p - 1))}
        >
          {t("common.prev")}
        </button>
        <div className="text-sm text-muted-foreground">
          {t("common.pageOf", { page, totalPages })}
        </div>
        <button
          className="inline-flex h-9 items-center justify-center rounded-md border border-input bg-background px-3 text-sm shadow-sm transition hover:bg-accent hover:text-accent-foreground disabled:opacity-50"
          disabled={page >= totalPages}
          onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
        >
          {t("common.next")}
        </button>
      </div>
    </div>
  );
}

type UserDetail = {
  id: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  role: string;
  emailVerified: string | null;
  avatar: string | null;
  createdAt: string;
  updatedAt: string;
  signUpIpAddress: string | null;
  googleAccountId: string | null;
  currentCredits: number;
  lastCreditRefreshAt: string | null;
};

type CreditTransaction = {
  id: string;
  type: string;
  amount: number;
  createdAt: string;
  paymentIntentId: string | null;
  description: string;
};

export function UserDetailPage({ userId }: { userId: string }) {
  const t = useT();
  const apiJson = useApiJson();
  const [data, setData] = useState<{ user: UserDetail; transactions: CreditTransaction[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      setError(null);
      try {
        const res = await apiJson<{ user: UserDetail; transactions: CreditTransaction[] }>(`/api/admin/users/${encodeURIComponent(userId)}`);
        setData(res);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Failed to load user");
        setData(null);
      }
    })();
  }, [userId]);

  const displayName = data?.user ? [data.user.firstName, data.user.lastName].filter(Boolean).join(" ") || data.user.email || data.user.id : userId;

  return (
    <div className="px-6 py-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="text-xs text-muted-foreground">{t("admin.users.userLabel")}</div>
          <h1 className="text-2xl font-bold">{displayName}</h1>
          <div className="mt-1 text-xs font-mono text-muted-foreground">{userId}</div>
        </div>
        <Link className="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground" href="/users">
          {t("common.back")}
        </Link>
      </div>

      {error ? (
        <div className="mt-4 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </div>
      ) : null}
      {!data ? <div className="mt-6 text-sm text-muted-foreground">{t("common.loading")}</div> : null}

      {data ? (
        <div className="mt-6 grid gap-6 lg:grid-cols-3">
          <div className="rounded-xl border border-border bg-card p-5 text-card-foreground shadow-sm">
            <div className="text-sm font-semibold">{t("admin.users.profileTitle")}</div>
            <div className="mt-3 space-y-2 text-sm text-muted-foreground">
              <div>
                {t("admin.users.fields.email")}: <span className="text-foreground">{data.user.email ?? "-"}</span>
              </div>
              <div>
                {t("admin.users.fields.name")}:{" "}
                <span className="text-foreground">
                  {[data.user.firstName, data.user.lastName].filter(Boolean).join(" ") || "-"}
                </span>
              </div>
              <div>
                {t("admin.users.fields.role")}: <span className="text-foreground">{data.user.role}</span>
              </div>
              <div>
                {t("admin.users.fields.verified")}:{" "}
                <span className="text-foreground">{data.user.emailVerified ? t("common.yes") : t("common.no")}</span>
              </div>
              <div>
                {t("admin.users.fields.credits")}: <span className="text-foreground">{data.user.currentCredits}</span>
              </div>
              <div className="mt-3 text-xs text-muted-foreground">
                {t("admin.users.fields.created")}: {new Date(data.user.createdAt).toLocaleString()}
              </div>
            </div>
          </div>

          <div className="lg:col-span-2 rounded-xl border border-border bg-card p-5 text-card-foreground shadow-sm">
            <div className="text-sm font-semibold">{t("admin.users.transactionsTitle")}</div>
            <div className="mt-3 space-y-3">
              {data.transactions.length ? (
                data.transactions.map((t) => (
                  <div
                    key={t.id}
                    className="flex items-start justify-between gap-4 rounded-lg border border-border bg-background px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="text-sm">{t.description}</div>
                      <div className="mt-1 text-xs text-muted-foreground">
                        {t.type} · {new Date(t.createdAt).toLocaleString()}
                        {t.paymentIntentId ? <span className="ml-2 font-mono">{t.paymentIntentId}</span> : null}
                      </div>
                    </div>
                    <div className="shrink-0 text-sm">{t.amount}</div>
                  </div>
                ))
              ) : (
                <div className="text-sm text-muted-foreground">{t("admin.users.transactionsNone")}</div>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
