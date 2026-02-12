import React, { useEffect, useState } from "react";
import { useT } from "../i18n/I18nProvider";

type MarketplaceItem = {
  itemType: string;
  itemId: string;
  name: string;
  description: string;
  credits: number;
  purchased: boolean;
};

type ItemsResponse = { items: MarketplaceItem[] };

type SessionInfo = {
  currentCredits: number;
};

function classNames(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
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

export default function MarketplacePage(props: { session: SessionInfo | null; onRefreshSession: () => Promise<void> }) {
  const t = useT();
  const apiJson = useApiJson();
  const [items, setItems] = useState<MarketplaceItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [status, setStatus] = useState<string | null>(null);

  const refresh = async () => {
    setIsLoading(true);
    setStatus(null);
    try {
      const resp = await apiJson<ItemsResponse>("/api/marketplace/items");
      setItems(resp.items);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : t("dashboard.marketplace.loadFailed"));
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    refresh().catch(() => {});
  }, []);

  const credits = props.session?.currentCredits ?? 0;

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-border bg-card p-5 text-card-foreground shadow-sm">
        <div className="text-sm font-semibold">{t("dashboard.marketplace.title")}</div>
        <div className="mt-1 text-sm text-muted-foreground">{t("dashboard.marketplace.description")}</div>
        <div className="mt-3 text-sm text-muted-foreground">
          {t("dashboard.marketplace.yourCredits")}
          <span className="font-semibold text-foreground">{credits.toLocaleString()}</span>
        </div>
      </div>

      {status ? (
        <div className="rounded-xl border border-border bg-muted/40 p-4 text-sm text-muted-foreground">{status}</div>
      ) : null}

      {isLoading ? (
        <div className="rounded-xl border border-border bg-muted/40 p-6 text-muted-foreground">{t("common.loading")}</div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => (
            <div key={`${item.itemType}:${item.itemId}`} className="rounded-xl border border-border bg-background p-5 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-base font-semibold">{item.name}</div>
                  <div className="mt-1 text-sm text-muted-foreground">{item.description}</div>
                </div>
                <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                  {t("dashboard.marketplace.creditsBadge", { credits: item.credits })}
                </span>
              </div>

              <div className="mt-5">
                {item.purchased ? (
                  <button className="inline-flex h-10 w-full items-center justify-center rounded-md bg-muted px-4 text-sm font-medium text-muted-foreground" disabled>
                    {t("dashboard.marketplace.purchased")}
                  </button>
                ) : (
                  <button
                    className={classNames(
                      "inline-flex h-10 w-full items-center justify-center rounded-md px-4 text-sm font-medium shadow-sm transition focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                      "bg-primary text-primary-foreground hover:opacity-90"
                    )}
                    onClick={async () => {
                      setStatus(null);
                      try {
                        await apiJson("/api/marketplace/purchase", {
                          method: "POST",
                          headers: { "content-type": "application/json" },
                          body: JSON.stringify({ itemType: item.itemType, itemId: item.itemId }),
                        });
                        setStatus(t("dashboard.marketplace.purchasedStatus", { name: item.name }));
                        await props.onRefreshSession().catch(() => {});
                        await refresh();
                      } catch (e) {
                        setStatus(e instanceof Error ? e.message : t("dashboard.marketplace.purchaseFailed"));
                      }
                    }}
                  >
                    {t("dashboard.marketplace.buy")}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
