import React, { useEffect, useState } from "react";
import { useT } from "../../i18n/I18nProvider";
import {
  BUTTON_OUTLINE_CLASS,
  CARD_CLASS,
  ERROR_BOX_CLASS,
  Page,
  classNames,
  useApiJson,
} from "../adminShared";

type AdminStats = {
  totalUsers: number;
  totalCredits: number;
  totalTransactions: number;
};

function StatCard(props: { title: string; value: string; hint: string }) {
  return (
    <div className={CARD_CLASS}>
      <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{props.title}</div>
      <div className="mt-2 text-3xl font-bold">{props.value}</div>
      <div className="mt-2 text-sm text-muted-foreground">{props.hint}</div>
    </div>
  );
}

export function AdminOverviewPage() {
  const t = useT();
  const apiJson = useApiJson();
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const load = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await apiJson<AdminStats>("/api/admin/stats");
      setStats(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("admin.overview.loadFailed"));
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  return (
    <Page title={t("admin.overview.title")}>
      <div className="flex items-center justify-between gap-4">
        <div className="text-sm text-muted-foreground">{t("admin.overview.subtitle")}</div>
        <button className={BUTTON_OUTLINE_CLASS} onClick={() => load()}>
          {t("common.refresh")}
        </button>
      </div>

      {error ? <div className={classNames("mt-4", ERROR_BOX_CLASS)}>{error}</div> : null}

      <div className="mt-6 grid gap-4 md:grid-cols-3">
        <StatCard title={t("admin.overview.totalUsers")} value={isLoading ? t("common.loading") : String(stats?.totalUsers ?? 0)} hint={t("admin.overview.totalUsersHint")} />
        <StatCard title={t("admin.overview.totalCredits")} value={isLoading ? t("common.loading") : String(stats?.totalCredits ?? 0)} hint={t("admin.overview.totalCreditsHint")} />
        <StatCard title={t("admin.overview.totalTransactions")} value={isLoading ? t("common.loading") : String(stats?.totalTransactions ?? 0)} hint={t("admin.overview.totalTransactionsHint")} />
      </div>
    </Page>
  );
}

