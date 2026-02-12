import React, { useEffect, useMemo, useState } from "react";
import { Link, Route, Router, Switch, useLocation } from "wouter";
import BillingPage from "./BillingPage";
import MarketplacePage from "./MarketplacePage";
import AccountPage from "./AccountPage";
import DashboardSettingsPage from "./DashboardSettingsPage";
import ThemeSwitch from "../ui/ThemeSwitch";
import { I18nProvider, useT } from "../i18n/I18nProvider";
import { LocaleSwitch } from "../i18n/LocaleSwitch";
import { t as translate, type Locale } from "@pkg/shared";

type Props = {
  locale: Locale;
  initialPath: string;
  initialSearch: string;
  stripePublishableKey: string;
};

type SessionResponse =
  | { session: null }
  | {
      session: {
        id: string;
        userId: string;
        user: {
          id: string;
          email: string | null;
          firstName: string | null;
          lastName: string | null;
          role: string;
          currentCredits: number;
          emailVerified: string | null;
        };
        teams?: Array<{
          id: string;
          name: string;
          role: { id: string; name: string; isSystemRole: boolean };
          permissions: string[];
        }>;
        selectedTeam?: string;
      };
    };

type Session = Exclude<SessionResponse["session"], null>;

function classNames(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

function AppShell({ children }: { children: React.ReactNode }) {
  return <div className="min-h-svh bg-background text-foreground">{children}</div>;
}

function Sidebar() {
  const [location] = useLocation();
  const t = useT();

  const items = useMemo(
    () => [
      { href: "/", label: t("dashboard.sidebar.dashboard"), kind: "spa" as const },
      { href: "/teams", label: t("dashboard.sidebar.teams"), kind: "spa" as const },
      { href: "/billing", label: t("dashboard.sidebar.billing"), kind: "spa" as const },
      { href: "/marketplace", label: t("dashboard.sidebar.marketplace"), kind: "spa" as const },
      { href: "/account", label: t("dashboard.sidebar.account"), kind: "spa" as const },
      { href: "/chat", label: t("dashboard.sidebar.chat"), kind: "full" as const },
      { href: "/settings", label: t("dashboard.sidebar.settings"), kind: "spa" as const },
    ],
    [t]
  );

  return (
    <aside className="w-64 shrink-0 border-r border-border bg-sidebar text-sidebar-foreground">
      <div className="px-5 py-4">
        <div className="text-sm font-semibold tracking-wide">{t("dashboard.appName")}</div>
        <div className="mt-1 text-xs text-muted-foreground">{t("dashboard.sidebar.dashboard")}</div>
      </div>

      <nav className="px-2 pb-4">
        {items.map((item) => {
          const isActive =
            item.kind !== "spa"
              ? false
              : item.href === "/"
                ? location === "/"
                : location === item.href || location.startsWith(`${item.href}/`);

          const linkClass = classNames(
            "flex items-center rounded-md px-3 py-2 text-sm transition",
            isActive
              ? "bg-accent text-accent-foreground"
              : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
          );

          if (item.kind === "spa") {
            return (
              <Link key={item.href} href={item.href} className={linkClass}>
                {item.label}
              </Link>
            );
          }

          return (
            <a key={item.href} href={item.href} className={linkClass}>
              {item.label}
            </a>
          );
        })}
      </nav>
    </aside>
  );
}

function Topbar({ session, onRefreshSession }: { session: Session | null; onRefreshSession: () => Promise<void> }) {
  const t = useT();
  const displayName =
    session?.user
      ? [session.user.firstName, session.user.lastName].filter(Boolean).join(" ") || session.user.email
      : t("common.loading");

  const selectedTeamName = useMemo(() => {
    if (!session?.teams?.length) return t("dashboard.topbar.noTeam");
    const selectedId = session.selectedTeam ?? session.teams[0]?.id;
    return session.teams.find((team) => team.id === selectedId)?.name || session.teams[0]?.name || t("dashboard.topbar.teamFallback");
  }, [session?.teams, session?.selectedTeam, t]);

  const selectedTeamId = useMemo(() => {
    if (!session?.teams?.length) return "";
    return session.selectedTeam ?? session.teams[0]?.id ?? "";
  }, [session?.teams, session?.selectedTeam]);

  return (
    <header className="sticky top-0 z-40 flex items-center justify-between border-b border-border bg-background/70 px-6 py-4 backdrop-blur supports-[backdrop-filter]:bg-background/50">
      <div>
        <div className="text-xs text-muted-foreground">{t("dashboard.topbar.workspace")}</div>
        <div className="text-lg font-semibold">{selectedTeamName}</div>
      </div>

      <div className="flex items-center gap-3">
        <ThemeSwitch />
        <LocaleSwitch />
        {session?.teams?.length ? (
          <select
            className="h-9 rounded-md border border-input bg-background px-2 text-sm text-foreground shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            value={selectedTeamId}
            onChange={async (e) => {
              const teamId = e.target.value;
              if (!teamId) return;
              await fetch(`/api/teams/${encodeURIComponent(teamId)}/select`, {
                method: "POST",
                credentials: "include",
                headers: { "content-type": "application/json" },
                body: "{}",
              }).catch(() => {});
              await onRefreshSession().catch(() => {});
            }}
            aria-label={t("dashboard.topbar.selectTeam")}
          >
            {session.teams.map((team) => (
              <option key={team.id} value={team.id}>
                {team.name || team.id}
              </option>
            ))}
          </select>
        ) : null}
        <div className="text-sm text-muted-foreground">
          {session?.user ? t("dashboard.topbar.signedInAs", { name: displayName ?? "" }) : t("common.loading")}
        </div>
        <button
          className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground shadow-sm transition hover:bg-accent hover:text-accent-foreground"
          onClick={async () => {
            await fetch("/api/auth/logout", { method: "POST", credentials: "include" }).catch(() => {});
            window.location.href = "/sign-in";
          }}
        >
          {t("common.logout")}
        </button>
      </div>
    </header>
  );
}

function Page({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="px-6 py-6">
      <h1 className="text-2xl font-bold">{title}</h1>
      <div className="mt-4">{children}</div>
    </div>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-border bg-card p-5 text-card-foreground shadow-sm">
      <div className="text-sm font-semibold">{title}</div>
      <div className="mt-2 text-sm text-muted-foreground">{children}</div>
    </div>
  );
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

function EmailVerificationDialog(props: { session: Session; onRefreshSession: () => Promise<void> }) {
  const t = useT();
  const apiJson = useApiJson();
  const [status, setStatus] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [cooldownUntilMs, setCooldownUntilMs] = useState(0);

  const isVerified = !!props.session.user.emailVerified;
  const email = props.session.user.email ?? "";

  useEffect(() => {
    if (isVerified) {
      setStatus(null);
      setIsSending(false);
      setCooldownUntilMs(0);
    }
  }, [isVerified]);

  if (isVerified) return null;

  const remainingSeconds = Math.max(0, Math.ceil((cooldownUntilMs - Date.now()) / 1000));
  const canResend = remainingSeconds <= 0 && !isSending;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-lg rounded-2xl border border-border bg-popover p-6 text-popover-foreground shadow-2xl">
        <div className="text-lg font-semibold">{t("dashboard.emailVerification.title")}</div>
        <div className="mt-2 text-sm text-muted-foreground">
          {t("dashboard.emailVerification.descWithEmail", { email: email || t("dashboard.emailVerification.yourEmail") })}
        </div>
        <div className="mt-2 text-sm text-muted-foreground">
          {t("dashboard.emailVerification.devTip")}
        </div>

        {status ? <div className="mt-4 rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm">{status}</div> : null}

        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:justify-end">
          <button
            className="h-10 rounded-md border border-input bg-background px-3 text-sm shadow-sm transition hover:bg-accent hover:text-accent-foreground"
            onClick={async () => {
              await fetch("/api/auth/logout", { method: "POST", credentials: "include" }).catch(() => {});
              window.location.href = "/sign-in";
            }}
          >
            {t("dashboard.emailVerification.signOut")}
          </button>

          <a
            className="h-10 rounded-md border border-input bg-background px-3 py-2 text-center text-sm shadow-sm transition hover:bg-accent hover:text-accent-foreground"
            href="/verify-email"
          >
            {t("dashboard.emailVerification.openVerifyPage")}
          </a>

          <button
            className={classNames(
              "h-10 rounded-md px-3 text-sm font-medium transition focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
              canResend ? "bg-primary text-primary-foreground hover:opacity-90" : "bg-muted text-muted-foreground"
            )}
            disabled={!canResend}
            onClick={async () => {
              setIsSending(true);
              setStatus(t("dashboard.emailVerification.sending"));
              try {
                await apiJson("/api/auth/resend-verification", {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: "{}",
                });
                setCooldownUntilMs(Date.now() + 60_000);
                setStatus(t("dashboard.emailVerification.sent"));
              } catch (e) {
                setStatus(e instanceof Error ? e.message : t("dashboard.emailVerification.failedResend"));
              } finally {
                setIsSending(false);
              }
            }}
          >
            {remainingSeconds > 0
              ? t("dashboard.emailVerification.waitSeconds", { seconds: remainingSeconds })
              : t("dashboard.emailVerification.resend")}
          </button>

          <button
            className="h-10 rounded-md border border-input bg-background px-3 text-sm shadow-sm transition hover:bg-accent hover:text-accent-foreground"
            onClick={async () => {
              setStatus(t("dashboard.emailVerification.refreshing"));
              await props.onRefreshSession().catch(() => {});
              setStatus(null);
            }}
          >
            {t("dashboard.emailVerification.refreshCta")}
          </button>
        </div>
      </div>
    </div>
  );
}

function DashboardHome({ session }: { session: Session | null }) {
  const t = useT();
  const credits = session?.user ? session.user.currentCredits.toLocaleString() : t("common.loading");
  const teamCount = session?.teams?.length ?? 0;
  const selectedTeamName = session?.teams?.find((t) => t.id === (session?.selectedTeam ?? ""))?.name ?? session?.teams?.[0]?.name ?? "—";

  return (
    <Page title={t("dashboard.home.title")}>
      <div className="grid gap-4 md:grid-cols-3">
        <Card title={t("dashboard.home.creditsCardTitle")}>{credits}</Card>
        <Card title={t("dashboard.home.teamsCardTitle")}>
          <div className="flex items-center justify-between">
            <div>{t("dashboard.home.teamsCount", { count: teamCount })}</div>
            <Link className="underline" href="/teams">
              {t("common.open")}
            </Link>
          </div>
          <div className="mt-2 text-xs text-muted-foreground">{t("dashboard.home.selectedTeam", { name: selectedTeamName })}</div>
        </Card>
        <Card title={t("dashboard.home.billingCardTitle")}>
          <div className="flex items-center justify-between">
            <div>{t("dashboard.home.topUpCredits")}</div>
            <Link className="underline" href="/billing">
              {t("common.open")}
            </Link>
          </div>
        </Card>
      </div>

      <div className="mt-6 rounded-xl border border-border bg-muted/40 p-6">
        <div className="text-sm font-semibold">{t("dashboard.home.nextStepsTitle")}</div>
        <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-muted-foreground">
          <li>
            {t("dashboard.home.goTo")}
            <Link href="/teams" className="underline underline-offset-4 text-foreground hover:text-primary">
              {t("dashboard.sidebar.teams")}
            </Link>
            {t("dashboard.home.toManageWorkspace")}
          </li>
          <li>
            {t("dashboard.home.goTo")}
            <Link href="/billing" className="underline underline-offset-4 text-foreground hover:text-primary">
              {t("dashboard.sidebar.billing")}
            </Link>
            {t("dashboard.home.toTopUpCredits")}
          </li>
          <li>
            {t("dashboard.home.goTo")}
            <a href="/chat" className="underline underline-offset-4 text-foreground hover:text-primary">
              {t("dashboard.sidebar.chat")}
            </a>
            {t("dashboard.home.toTestChat")}
          </li>
        </ul>
      </div>
    </Page>
  );
}

type Team = { id: string; name: string; description: string | null; avatarUrl: string | null };

function TeamsIndexPage() {
  const t = useT();
  const apiJson = useApiJson();
  const [teams, setTeams] = useState<Team[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [isCreating, setIsCreating] = useState(false);

  const refresh = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await apiJson<{ teams: Team[] }>("/api/teams");
      setTeams(data.teams);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("dashboard.teams.loadFailed"));
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    refresh();
  }, []);

  return (
    <Page title={t("dashboard.teams.title")}>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-border bg-card p-5 text-card-foreground shadow-sm">
          <div className="text-sm font-semibold">{t("dashboard.teams.createCardTitle")}</div>
          <div className="mt-3 grid gap-3">
            <input
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              placeholder={t("dashboard.teams.namePlaceholder")}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <textarea
              className="w-full resize-none rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              placeholder={t("dashboard.teams.descriptionPlaceholder")}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
            />
            <button
              className="inline-flex h-10 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground shadow-sm transition hover:opacity-90 disabled:opacity-50"
              disabled={isCreating || !name.trim()}
              onClick={async () => {
                setIsCreating(true);
                setError(null);
                try {
                  await apiJson("/api/teams", {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ name, description: description || undefined }),
                  });
                  setName("");
                  setDescription("");
                  await refresh();
                } catch (e) {
                  setError(e instanceof Error ? e.message : t("dashboard.teams.createFailed"));
                } finally {
                  setIsCreating(false);
                }
              }}
            >
              {isCreating ? t("dashboard.teams.creating") : t("dashboard.teams.create")}
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card p-5 text-card-foreground shadow-sm">
          <div className="text-sm font-semibold">{t("dashboard.teams.myTeamsTitle")}</div>
          <div className="mt-3">
            {isLoading ? (
              <div className="text-sm text-muted-foreground">{t("common.loading")}</div>
            ) : teams.length === 0 ? (
              <div className="text-sm text-muted-foreground">{t("dashboard.teams.noTeams")}</div>
            ) : (
              <div className="grid gap-2">
                {teams.map((team) => (
                  <Link
                    key={team.id}
                    href={`/teams/${team.id}`}
                    className="flex items-center justify-between rounded-md border border-border bg-background px-3 py-2 text-sm transition hover:bg-accent hover:text-accent-foreground"
                  >
                    <span className="font-medium">{team.name}</span>
                    <span className="text-xs text-muted-foreground">{t("common.open")}</span>
                  </Link>
                ))}
              </div>
            )}

            {error ? <div className="mt-3 text-sm text-destructive">{error}</div> : null}
          </div>
        </div>
      </div>
    </Page>
  );
}

type TeamMember = {
  id: string;
  userId: string;
  roleId: string;
  roleName: string;
  isSystemRole: boolean;
  isActive: boolean;
  joinedAt: string | null;
  user: { email: string; firstName: string | null; lastName: string | null };
};

function TeamDetailPage({ teamId }: { teamId: string }) {
  const t = useT();
  const apiJson = useApiJson();
  const [, setLocation] = useLocation();
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [invites, setInvites] = useState<Array<{ id: string; email: string; roleId: string; isSystemRole: boolean }>>(
    []
  );
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"member" | "admin" | "guest">("member");
  const [isInviting, setIsInviting] = useState(false);

  const refresh = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const membersRes = await apiJson<{ members: TeamMember[] }>(`/api/teams/${teamId}/members`);
      setMembers(membersRes.members);
      const invitesRes = await apiJson<{ invitations: Array<{ id: string; email: string; roleId: string; isSystemRole: boolean }> }>(
        `/api/teams/${teamId}/invitations`
      );
      setInvites(invitesRes.invitations);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("dashboard.teams.loadTeamFailed"));
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    refresh();
  }, [teamId]);

  return (
    <Page title={t("dashboard.teams.teamTitle")}>
      {isLoading ? <div className="text-sm text-muted-foreground">{t("common.loading")}</div> : null}
      {error ? <div className="mb-4 text-sm text-destructive">{error}</div> : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-border bg-card p-5 text-card-foreground shadow-sm">
          <div className="text-sm font-semibold">{t("dashboard.teams.inviteMemberTitle")}</div>
          <div className="mt-3 grid gap-3">
            <input
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              placeholder={t("auth.emailLabel")}
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
            />
            <select
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as any)}
            >
              <option value="member">{t("dashboard.teams.roleMember")}</option>
              <option value="admin">{t("dashboard.teams.roleAdmin")}</option>
              <option value="guest">{t("dashboard.teams.roleGuest")}</option>
            </select>
            <button
              className="inline-flex h-10 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground shadow-sm transition hover:opacity-90 disabled:opacity-50"
              disabled={isInviting || !inviteEmail.trim()}
              onClick={async () => {
                setIsInviting(true);
                setError(null);
                try {
                  await apiJson(`/api/teams/${teamId}/invitations`, {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ email: inviteEmail, roleId: inviteRole, isSystemRole: true }),
                  });
                  setInviteEmail("");
                  await refresh();
                } catch (e) {
                  setError(e instanceof Error ? e.message : t("dashboard.teams.inviteFailed"));
                } finally {
                  setIsInviting(false);
                }
              }}
            >
              {isInviting ? t("common.sending") : t("dashboard.teams.sendInvite")}
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card p-5 text-card-foreground shadow-sm">
          <div className="text-sm font-semibold">{t("dashboard.teams.pendingInvitationsTitle")}</div>
          <div className="mt-3 grid gap-2">
            {invites.length === 0 ? (
              <div className="text-sm text-muted-foreground">{t("dashboard.teams.noPendingInvites")}</div>
            ) : (
              invites.map((inv) => (
                <div
                  key={inv.id}
                  className="flex items-center justify-between rounded-md border border-border bg-background px-3 py-2 text-sm"
                >
                  <div className="text-foreground">{inv.email}</div>
                  <button
                    className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
                    onClick={async () => {
                      try {
                        await apiJson(`/api/teams/invitations/${inv.id}`, { method: "DELETE" });
                        await refresh();
                      } catch (e) {
                        setError(e instanceof Error ? e.message : t("dashboard.teams.cancelInviteFailed"));
                      }
                    }}
                  >
                    {t("common.cancel")}
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="lg:col-span-2 rounded-xl border border-border bg-card p-5 text-card-foreground shadow-sm">
          <div className="text-sm font-semibold">{t("dashboard.teams.membersTitle")}</div>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="py-2">{t("dashboard.teams.table.user")}</th>
                  <th className="py-2">{t("dashboard.teams.table.role")}</th>
                  <th className="py-2">{t("dashboard.teams.table.status")}</th>
                  <th className="py-2 text-right">{t("dashboard.teams.table.actions")}</th>
                </tr>
              </thead>
              <tbody className="text-foreground">
                {members.map((m) => (
                  <tr key={m.id} className="border-t border-border">
                    <td className="py-2">
                      {m.user.firstName || m.user.lastName
                        ? `${m.user.firstName ?? ""} ${m.user.lastName ?? ""}`.trim()
                        : m.user.email}
                    </td>
                    <td className="py-2">
                      {m.isSystemRole ? (
                        <select
                          className="h-8 rounded-md border border-input bg-background px-2 text-xs shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:opacity-50"
                          value={m.roleId}
                          disabled={m.roleId === "owner"}
                          onChange={async (e) => {
                            const next = e.target.value;
                            setError(null);
                            try {
                              await apiJson(`/api/teams/${teamId}/members/${encodeURIComponent(m.userId)}/role`, {
                                method: "PATCH",
                                headers: { "content-type": "application/json" },
                                body: JSON.stringify({
                                  roleId: next,
                                  isSystemRole: true,
                                }),
                              });
                              await refresh();
                            } catch (err) {
                              setError(err instanceof Error ? err.message : t("dashboard.teams.updateRoleFailed"));
                            }
                          }}
                          aria-label={t("dashboard.teams.changeRole")}
                        >
                          {/* system roles */}
                          <option value="owner">{t("dashboard.teams.roleOwner")}</option>
                          <option value="admin">{t("dashboard.teams.roleAdmin")}</option>
                          <option value="member">{t("dashboard.teams.roleMember")}</option>
                          <option value="guest">{t("dashboard.teams.roleGuest")}</option>
                        </select>
                      ) : (
                        <span>{m.roleName}</span>
                      )}
                    </td>
                    <td className="py-2">{m.isActive ? t("dashboard.teams.active") : t("dashboard.teams.inactive")}</td>
                    <td className="py-2 text-right">
                      <button
                        className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground disabled:opacity-50"
                        disabled={m.isSystemRole && m.roleId === "owner"}
                        onClick={async () => {
                          setError(null);
                          try {
                            await apiJson(`/api/teams/${teamId}/members/${encodeURIComponent(m.userId)}`, { method: "DELETE" });
                            await refresh();
                          } catch (err) {
                            setError(err instanceof Error ? err.message : t("dashboard.teams.removeMemberFailed"));
                          }
                        }}
                      >
                        {t("common.remove")}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-2 rounded-xl border border-border bg-card p-5 text-card-foreground shadow-sm">
          <div className="text-sm font-semibold">{t("dashboard.teams.dangerZoneTitle")}</div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm text-muted-foreground">{t("dashboard.teams.deleteTeamDesc")}</div>
            <button
              className="inline-flex h-10 items-center justify-center rounded-md bg-destructive px-4 text-sm font-medium text-white shadow-sm transition hover:opacity-90"
              onClick={async () => {
                const ok = window.confirm(t("dashboard.teams.deleteConfirm"));
                if (!ok) return;
                setError(null);
                try {
                  await apiJson(`/api/teams/${teamId}`, { method: "DELETE" });
                  setLocation("/teams");
                } catch (err) {
                  setError(err instanceof Error ? err.message : t("dashboard.teams.deleteFailed"));
                }
              }}
            >
              {t("dashboard.teams.deleteTeam")}
            </button>
          </div>
        </div>
      </div>
    </Page>
  );
}

function Placeholder({ title, hint }: { title: string; hint: string }) {
  return (
    <Page title={title}>
      <div className="rounded-xl border border-dashed border-border bg-muted/40 p-6 text-muted-foreground">
        <div className="text-sm">{hint}</div>
      </div>
    </Page>
  );
}

export default function DashboardApp(props: Props) {
  const isServer = typeof window === "undefined";

  const [sessionResp, setSessionResp] = useState<SessionResponse | null>(null);
  const refreshSession = async () => {
    const res = await fetch("/api/session", { credentials: "include" });
    const data = (await res.json().catch(() => ({ session: null }))) as SessionResponse;
    setSessionResp(data);
  };
  useEffect(() => {
    refreshSession().catch(() => setSessionResp({ session: null }));
  }, []);

  const session = sessionResp?.session ?? null;

  return (
    <I18nProvider locale={props.locale}>
      <Router
        base="/dashboard"
        ssrPath={isServer ? props.initialPath : undefined}
        ssrSearch={isServer ? props.initialSearch : undefined}
      >
        <AppShell>
          {session ? <EmailVerificationDialog session={session} onRefreshSession={refreshSession} /> : null}
          <div className="flex min-h-svh">
            <Sidebar />

            <div className="flex min-w-0 flex-1 flex-col">
              <Topbar session={session} onRefreshSession={refreshSession} />

              <div className="min-h-0 flex-1 overflow-auto">
                <Switch>
                  <Route path="/">
                    <DashboardHome session={session} />
                  </Route>

                  <Route path="/teams">
                    <TeamsIndexPage />
                  </Route>
                  <Route path="/teams/:teamId">
                    {(params) => <TeamDetailPage teamId={params.teamId} />}
                  </Route>
                  <Route path="/billing">
                    <Page title={translate(props.locale, "dashboard.sidebar.billing")}>
                      <BillingPage
                        session={
                          session
                            ? {
                                email: session.user.email,
                                emailVerified: session.user.emailVerified,
                                currentCredits: session.user.currentCredits,
                              }
                            : null
                        }
                        stripePublishableKey={props.stripePublishableKey}
                        onRefreshSession={refreshSession}
                      />
                    </Page>
                  </Route>
                  <Route path="/marketplace">
                    <Page title={translate(props.locale, "dashboard.sidebar.marketplace")}>
                      <MarketplacePage
                        session={session ? { currentCredits: session.user.currentCredits } : null}
                        onRefreshSession={refreshSession}
                      />
                    </Page>
                  </Route>
                  <Route path="/account">
                    <Page title={translate(props.locale, "dashboard.sidebar.account")}>
                      <AccountPage currentEmail={session?.user?.email ?? null} />
                    </Page>
                  </Route>

                  <Route path="/settings/sessions">
                    <Page title={translate(props.locale, "dashboard.sidebar.settings")}>
                      <DashboardSettingsPage
                        tab="sessions"
                        profile={
                          session?.user
                            ? {
                                firstName: session.user.firstName,
                                lastName: session.user.lastName,
                                email: session.user.email,
                                emailVerified: session.user.emailVerified,
                              }
                            : null
                        }
                        showHeading={false}
                      />
                    </Page>
                  </Route>
                  <Route path="/settings">
                    <Page title={translate(props.locale, "dashboard.sidebar.settings")}>
                      <DashboardSettingsPage
                        tab="profile"
                        profile={
                          session?.user
                            ? {
                                firstName: session.user.firstName,
                                lastName: session.user.lastName,
                                email: session.user.email,
                                emailVerified: session.user.emailVerified,
                              }
                            : null
                        }
                        showHeading={false}
                      />
                    </Page>
                  </Route>

                  <Route>
                    <Placeholder
                      title={translate(props.locale, "common.notFound")}
                      hint={translate(props.locale, "dashboard.notFoundHint")}
                    />
                  </Route>
                </Switch>
              </div>
            </div>
          </div>
        </AppShell>
      </Router>
    </I18nProvider>
  );
}
