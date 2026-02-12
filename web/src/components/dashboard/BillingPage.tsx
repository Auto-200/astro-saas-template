import React, { useMemo, useState, useEffect } from "react";
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { loadStripe } from "@stripe/stripe-js";

import { CREDIT_PACKAGES, CREDITS_EXPIRATION_YEARS, DISABLE_CREDIT_BILLING_SYSTEM, FREE_MONTHLY_CREDITS } from "../../api/consts";
import { useT } from "../i18n/I18nProvider";

type BillingSessionInfo = {
  email: string | null;
  emailVerified: string | null;
  currentCredits: number;
};

type Transaction = {
  id: string;
  createdAt: string;
  type: string;
  amount: number;
  description: string;
  expirationDate: string | null;
};

type TransactionsResponse = {
  transactions: Transaction[];
  pagination: { total: number; pages: number; current: number };
};

function classNames(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "2-digit" }).format(date);
}

function isExpired(expirationDate: string | null) {
  if (!expirationDate) return false;
  return new Date(expirationDate).getTime() < Date.now();
}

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

function Modal(props: { title: string; onClose: () => void; children: React.ReactNode }) {
  const t = useT();
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-xl rounded-2xl border border-border bg-popover text-popover-foreground shadow-2xl">
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <div className="text-sm font-semibold">{props.title}</div>
          <button
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition hover:bg-accent hover:text-accent-foreground"
            onClick={props.onClose}
            aria-label={t("common.close")}
          >
            ✕
          </button>
        </div>
        <div className="px-5 py-5">{props.children}</div>
      </div>
    </div>
  );
}

function PaymentForm(props: {
  packageId: string;
  clientSecret: string;
  onDone: (result: { credited: boolean }) => void;
  onError: (msg: string) => void;
}) {
  const t = useT();
  const apiJson = useApiJson();
  const stripe = useStripe();
  const elements = useElements();
  const [isProcessing, setIsProcessing] = useState(false);

  return (
    <form
      className="space-y-6"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!stripe || !elements) return;
        setIsProcessing(true);
        try {
          const result = await stripe.confirmPayment({ elements, redirect: "if_required" });
          if (result.error) {
            props.onError(result.error.message || t("dashboard.billing.paymentFailed"));
            return;
          }

          const intent = await stripe.retrievePaymentIntent(props.clientSecret);
          const paymentIntentId = intent.paymentIntent?.id;
          if (!paymentIntentId) throw new Error(t("dashboard.billing.noPaymentIntent"));

          const confirmRes = await apiJson<{ ok: true; credited: boolean }>("/api/billing/confirm", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ packageId: props.packageId, paymentIntentId }),
          });

          props.onDone({ credited: !!confirmRes.credited });
        } catch (error) {
          props.onError(error instanceof Error ? error.message : t("dashboard.billing.paymentFailed"));
        } finally {
          setIsProcessing(false);
        }
      }}
    >
      <div className="rounded-xl border border-border bg-muted/40 p-4">
        <PaymentElement />
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:justify-end">
        <button
          type="submit"
          disabled={!stripe || !elements || isProcessing}
          className={classNames(
            "inline-flex h-10 items-center justify-center rounded-md px-4 text-sm font-medium shadow-sm transition focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
            !stripe || !elements || isProcessing
              ? "bg-muted text-muted-foreground"
              : "bg-primary text-primary-foreground hover:opacity-90"
          )}
        >
          {isProcessing ? t("dashboard.billing.processing") : t("dashboard.billing.payNow")}
        </button>
      </div>
    </form>
  );
}

function TransactionHistory(props: { refreshKey: number }) {
  const t = useT();
  const apiJson = useApiJson();
  const [data, setData] = useState<TransactionsResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);

  const applyPageToUrl = (newPage: number) => {
    const url = new URL(window.location.href);
    url.searchParams.set("page", String(newPage));
    window.history.replaceState({}, "", url.toString());
  };

  useEffect(() => {
    const url = new URL(window.location.href);
    const maybePage = Number(url.searchParams.get("page") ?? "1");
    setPage(Number.isFinite(maybePage) && maybePage >= 1 ? maybePage : 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setError(null);

    apiJson<TransactionsResponse>(`/api/billing/transactions?page=${page}`)
      .then((resp) => {
        if (cancelled) return;
        setData(resp);
      })
      .catch((e) => {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : t("dashboard.billing.transactions.loadFailed"));
      })
      .finally(() => {
        if (cancelled) return;
        setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [page, props.refreshKey]);

  const totalPages = data?.pagination.pages ?? 1;

  return (
    <div className="rounded-xl border border-border bg-card p-5 text-card-foreground shadow-sm">
      <div className="text-sm font-semibold">{t("dashboard.billing.transactions.title")}</div>

      {isLoading ? (
        <div className="mt-4 text-sm text-muted-foreground">{t("common.loading")}</div>
      ) : error ? (
        <div className="mt-4 text-sm text-destructive">{error}</div>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="py-2 pr-4">{t("dashboard.billing.transactions.columns.date")}</th>
                <th className="py-2 pr-4">{t("dashboard.billing.transactions.columns.type")}</th>
                <th className="py-2 pr-4">{t("dashboard.billing.transactions.columns.amount")}</th>
                <th className="py-2 pr-4">{t("dashboard.billing.transactions.columns.description")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data?.transactions?.length ? (
                data.transactions.map((tx) => {
                  const expired = tx.type !== "USAGE" ? isExpired(tx.expirationDate) : false;
                  const amountClass =
                    tx.type === "USAGE" ? "text-destructive" : expired ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400";
                  return (
                    <tr key={tx.id} className="hover:bg-muted/40">
                      <td className="py-3 pr-4 text-muted-foreground">{formatDate(tx.createdAt)}</td>
                      <td className="py-3 pr-4">{tx.type.toLowerCase().replaceAll("_", " ")}</td>
                      <td className={classNames("py-3 pr-4 font-medium", amountClass)}>
                        {tx.type === "USAGE" ? "-" : "+"}
                        {Math.abs(tx.amount)}
                      </td>
                      <td className="py-3 pr-4">
                        <div className="flex items-center justify-between gap-3">
                          <div>{tx.description}</div>
                          {tx.type !== "USAGE" && tx.expirationDate ? (
                            <span
                              className={classNames(
                                "shrink-0 rounded-full px-2 py-0.5 text-xs",
                                expired ? "bg-destructive text-white" : "bg-muted text-muted-foreground"
                              )}
                            >
                              {expired ? t("dashboard.billing.transactions.expired") : t("dashboard.billing.transactions.expires")}:{" "}
                              {formatDate(tx.expirationDate)}
                            </span>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td className="py-6 text-center text-muted-foreground" colSpan={4}>
                    {t("dashboard.billing.transactions.none")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>

          {totalPages > 1 ? (
            <div className="mt-4 flex items-center justify-between">
              <button
                className="inline-flex h-9 items-center justify-center rounded-md border border-input bg-background px-3 text-sm shadow-sm transition hover:bg-accent hover:text-accent-foreground disabled:opacity-50"
                disabled={page <= 1}
                onClick={() => {
                  const next = Math.max(1, page - 1);
                  setPage(next);
                  applyPageToUrl(next);
                }}
              >
                {t("common.prev")}
              </button>
              <div className="text-sm text-muted-foreground">
                {t("dashboard.billing.transactions.pageOf", { page, totalPages })}
              </div>
              <button
                className="inline-flex h-9 items-center justify-center rounded-md border border-input bg-background px-3 text-sm shadow-sm transition hover:bg-accent hover:text-accent-foreground disabled:opacity-50"
                disabled={page >= totalPages}
                onClick={() => {
                  const next = Math.min(totalPages, page + 1);
                  setPage(next);
                  applyPageToUrl(next);
                }}
              >
                {t("common.next")}
              </button>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

export default function BillingPage(props: {
  session: BillingSessionInfo | null;
  stripePublishableKey: string;
  onRefreshSession: () => Promise<void>;
}) {
  const t = useT();
  const apiJson = useApiJson();
  const stripePromise = useMemo(
    () => (props.stripePublishableKey ? loadStripe(props.stripePublishableKey) : null),
    [props.stripePublishableKey]
  );

  const [status, setStatus] = useState<string | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [selectedPackageId, setSelectedPackageId] = useState<string | null>(null);
  const [clientSecret, setClientSecret] = useState<string | null>(null);
  const [transactionsRefreshKey, setTransactionsRefreshKey] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);

  if (DISABLE_CREDIT_BILLING_SYSTEM) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-muted/40 p-6 text-muted-foreground">
        {t("dashboard.billing.disabled")}
      </div>
    );
  }

  const credits = props.session?.currentCredits ?? 0;

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-border bg-card p-5 text-card-foreground shadow-sm">
        <div className="text-sm font-semibold">{t("dashboard.billing.creditsTitle")}</div>
        <div className="mt-2 text-3xl font-bold">{credits.toLocaleString()}</div>
        <div className="mt-1 text-sm text-muted-foreground">
          {t("dashboard.billing.freeMonthlyCredits", {
            credits: Math.round(FREE_MONTHLY_CREDITS).toLocaleString(),
            years: CREDITS_EXPIRATION_YEARS,
          })}
        </div>
      </div>

      {status ? (
        <div className="rounded-xl border border-border bg-muted/40 p-4 text-sm text-muted-foreground">
          <div>{status}</div>
          <div className="mt-3 flex justify-end">
            <button
              type="button"
              className="inline-flex h-9 items-center justify-center rounded-md border border-input bg-background px-3 text-sm text-foreground shadow-sm transition hover:bg-accent hover:text-accent-foreground disabled:opacity-50"
              disabled={isRefreshing}
              onClick={async () => {
                setIsRefreshing(true);
                try {
                  await props.onRefreshSession();
                  setTransactionsRefreshKey((x) => x + 1);
                } finally {
                  setIsRefreshing(false);
                }
              }}
            >
              {isRefreshing ? t("dashboard.billing.refreshing") : t("dashboard.billing.refresh")}
            </button>
          </div>
        </div>
      ) : null}

      <div className="rounded-xl border border-border bg-card p-5 text-card-foreground shadow-sm">
        <div className="text-sm font-semibold">{t("dashboard.billing.topUpTitle")}</div>
        <div className="mt-1 text-sm text-muted-foreground">{t("dashboard.billing.topUpDesc")}</div>

        <div className="mt-4 grid gap-4 lg:grid-cols-3">
          {CREDIT_PACKAGES.map((pkg) => (
            <div key={pkg.id} className="rounded-xl border border-border bg-background p-5 shadow-sm">
              <div className="text-2xl font-bold">{pkg.credits.toLocaleString()}</div>
              <div className="mt-1 text-sm text-muted-foreground">{t("dashboard.billing.creditsUnit")}</div>
              <div className="mt-3 text-2xl font-bold text-primary">${pkg.price}</div>
              <div className="mt-1 text-xs text-muted-foreground">{t("dashboard.billing.oneTimePayment")}</div>

              <button
                className={classNames(
                  "mt-5 inline-flex h-10 w-full items-center justify-center rounded-md px-4 text-sm font-medium shadow-sm transition focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                  props.session?.emailVerified ? "bg-primary text-primary-foreground hover:opacity-90" : "bg-muted text-muted-foreground"
                )}
                disabled={!props.session?.emailVerified}
                onClick={async () => {
                  if (!props.stripePublishableKey) {
                    setStatus(t("dashboard.billing.missingStripeKey"));
                    return;
                  }
                  setStatus(null);
                  try {
                    const resp = await apiJson<{ clientSecret: string }>("/api/billing/create-intent", {
                      method: "POST",
                      headers: { "content-type": "application/json" },
                      body: JSON.stringify({ packageId: pkg.id }),
                    });
                    setSelectedPackageId(pkg.id);
                    setClientSecret(resp.clientSecret);
                    setIsDialogOpen(true);
                  } catch (e) {
                    setStatus(e instanceof Error ? e.message : t("dashboard.billing.createIntentFailed"));
                  }
                }}
              >
                {t("dashboard.billing.purchase")}
              </button>
              {!props.session?.emailVerified ? (
                <div className="mt-2 text-xs text-muted-foreground">{t("dashboard.billing.verifyEmailToPurchase")}</div>
              ) : null}
            </div>
          ))}
        </div>
      </div>

      <TransactionHistory refreshKey={transactionsRefreshKey} />

      {isDialogOpen && clientSecret && selectedPackageId ? (
        <Modal
          title={t("dashboard.billing.purchaseCreditsTitle")}
          onClose={() => {
            setIsDialogOpen(false);
            setClientSecret(null);
            setSelectedPackageId(null);
          }}
        >
          {stripePromise ? (
            <Elements
              stripe={stripePromise}
              options={{
                clientSecret,
                appearance: {
                  theme:
                    typeof window === "undefined"
                      ? "stripe"
                      : document.documentElement.classList.contains("dark")
                        ? "night"
                        : document.documentElement.classList.contains("light")
                          ? "stripe"
                          : window.matchMedia("(prefers-color-scheme: dark)").matches
                            ? "night"
                            : "stripe",
                },
              }}
            >
              <PaymentForm
                packageId={selectedPackageId}
                clientSecret={clientSecret}
                onError={(msg) => setStatus(msg)}
                onDone={async ({ credited }) => {
                  setIsDialogOpen(false);
                  setClientSecret(null);
                  setSelectedPackageId(null);
                  setStatus(credited ? t("dashboard.billing.paymentSuccess") : t("dashboard.billing.paymentSuccessPending"));
                  setTransactionsRefreshKey((x) => x + 1);
                  await props.onRefreshSession().catch(() => {});
                }}
              />
            </Elements>
          ) : (
            <div className="text-sm text-muted-foreground">
              {t("dashboard.billing.stripeNotConfigured")}
            </div>
          )}
        </Modal>
      ) : null}
    </div>
  );
}
