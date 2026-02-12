import React, { useEffect, useState } from "react";
import { Link } from "wouter";
import { useT } from "../i18n/I18nProvider";

type Profile = {
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  emailVerified: string | null;
};

type SessionRow = {
  id: string;
  createdAt: number;
  expiresAt: number;
  isCurrentSession: boolean;
  ip: string | null;
  userAgent: string | null;
  authenticationType: string | null;
  expiration: number | null;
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

const INPUT_CLASS =
  "h-10 w-full rounded-md border border-input bg-background px-3 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";
const BUTTON_PRIMARY_CLASS =
  "inline-flex h-10 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground shadow-sm transition hover:opacity-90 disabled:opacity-50";
const CARD_CLASS = "rounded-xl border border-border bg-card p-6 text-card-foreground shadow-sm";
const ERROR_BOX_CLASS = "rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive";
const STATUS_BOX_CLASS = "rounded-md border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground";

export default function DashboardSettingsPage(props: {
  tab: "profile" | "sessions";
  profile: Profile | null;
  showHeading?: boolean;
}) {
  const t = useT();
  const apiJson = useApiJson();

  const isVerified = !!props.profile?.emailVerified;
  const showHeading = props.showHeading ?? true;

  const [firstName, setFirstName] = useState(props.profile?.firstName ?? "");
  const [lastName, setLastName] = useState(props.profile?.lastName ?? "");
  const [profileStatus, setProfileStatus] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  const [sessionsStatus, setSessionsStatus] = useState<string | null>(null);
  const [isLoadingSessions, setIsLoadingSessions] = useState(false);

  useEffect(() => {
    setFirstName(props.profile?.firstName ?? "");
    setLastName(props.profile?.lastName ?? "");
  }, [props.profile?.firstName, props.profile?.lastName]);

  const loadSessions = async () => {
    setIsLoadingSessions(true);
    setSessionsError(null);
    try {
      const data = await apiJson<{ sessions: SessionRow[] }>("/api/settings/sessions");
      setSessions(Array.isArray(data.sessions) ? data.sessions : []);
    } catch (e) {
      setSessionsError(e instanceof Error ? e.message : t("dashboard.settingsPage.sessions.loadFailed"));
    } finally {
      setIsLoadingSessions(false);
    }
  };

  useEffect(() => {
    if (props.tab !== "sessions") return;
    if (!isVerified) return;
    loadSessions();
  }, [props.tab, isVerified]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {showHeading ? (
          <div>
            <div className="text-lg font-semibold">{t("dashboard.sidebar.settings")}</div>
            <div className="mt-1 text-sm text-muted-foreground">{t("dashboard.settingsPage.subtitle")}</div>
          </div>
        ) : (
          <div className="text-sm text-muted-foreground">{t("dashboard.settingsPage.subtitle")}</div>
        )}
        <div className="inline-flex overflow-hidden rounded-md border border-border bg-background shadow-sm">
          <Link
            href="/settings"
            className={classNames(
              "inline-flex h-9 items-center justify-center px-3 text-sm font-medium transition",
              props.tab === "profile"
                ? "bg-accent text-accent-foreground"
                : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
            )}
          >
            {t("dashboard.settingsPage.nav.profile")}
          </Link>
          <Link
            href="/settings/sessions"
            className={classNames(
              "inline-flex h-9 items-center justify-center px-3 text-sm font-medium transition",
              props.tab === "sessions"
                ? "bg-accent text-accent-foreground"
                : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
            )}
          >
            {t("dashboard.settingsPage.nav.sessions")}
          </Link>
        </div>
      </div>

      {props.tab === "profile" ? (
        <div className={CARD_CLASS}>
          <div className="text-lg font-semibold">{t("dashboard.settingsPage.nav.profile")}</div>
          <p className="mt-1 text-sm text-muted-foreground">{t("dashboard.settingsPage.profile.description")}</p>

          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            <div className="grid gap-2">
              <label className="text-sm font-medium">{t("auth.firstNameLabel")}</label>
              <input
                className={INPUT_CLASS}
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                autoComplete="given-name"
                minLength={2}
                disabled={!isVerified || isSavingProfile}
              />
            </div>
            <div className="grid gap-2">
              <label className="text-sm font-medium">{t("auth.lastNameLabel")}</label>
              <input
                className={INPUT_CLASS}
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                autoComplete="family-name"
                minLength={2}
                disabled={!isVerified || isSavingProfile}
              />
            </div>
          </div>

          {!isVerified ? (
            <div className={classNames("mt-4", STATUS_BOX_CLASS)}>{t("dashboard.settingsPage.sessions.verifyToManage")}</div>
          ) : null}

          {profileError ? <div className={classNames("mt-4", ERROR_BOX_CLASS)}>{profileError}</div> : null}
          {profileStatus ? <div className={classNames("mt-4", STATUS_BOX_CLASS)}>{profileStatus}</div> : null}

          <div className="mt-4 flex justify-end">
            <button
              className={BUTTON_PRIMARY_CLASS}
              disabled={!isVerified || isSavingProfile || firstName.trim().length < 2 || lastName.trim().length < 2}
              onClick={async () => {
                setIsSavingProfile(true);
                setProfileError(null);
                setProfileStatus(t("common.saving"));
                try {
                  await apiJson<{ ok: true }>("/api/settings/profile", {
                    method: "PATCH",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ firstName: firstName.trim(), lastName: lastName.trim() }),
                  });
                  setProfileStatus(t("common.saved"));
                } catch (e) {
                  setProfileStatus(null);
                  setProfileError(e instanceof Error ? e.message : t("dashboard.settingsPage.profile.saveFailed"));
                } finally {
                  setIsSavingProfile(false);
                }
              }}
            >
              {t("dashboard.settingsPage.profile.saveChanges")}
            </button>
          </div>
        </div>
      ) : (
        <div className={CARD_CLASS}>
          <div className="text-lg font-semibold">{t("dashboard.settingsPage.nav.sessions")}</div>
          <p className="mt-1 text-sm text-muted-foreground">{t("dashboard.settingsPage.sessions.description")}</p>

          {!isVerified ? (
            <div className={classNames("mt-6", STATUS_BOX_CLASS)}>{t("dashboard.settingsPage.sessions.verifyToManage")}</div>
          ) : sessionsError ? (
            <div className={classNames("mt-6", ERROR_BOX_CLASS)}>{sessionsError}</div>
          ) : (
            <div className="mt-6 space-y-3">
              {isLoadingSessions ? <div className="text-sm text-muted-foreground">{t("common.loading")}</div> : null}

              {sessions.length ? (
                sessions.map((s) => (
                  <div
                    key={s.id}
                    className={classNames(
                      "rounded-xl border p-4",
                      s.isCurrentSession ? "border-primary/40 bg-muted/40" : "border-border bg-background"
                    )}
                  >
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
                          <span>{t("dashboard.settingsPage.sessions.sessionLabel")}</span>
                          {s.isCurrentSession ? (
                            <span className="rounded-full bg-primary px-2 py-0.5 text-xs text-primary-foreground">
                              {t("dashboard.settingsPage.sessions.currentDevice")}
                            </span>
                          ) : null}
                          {s.authenticationType ? (
                            <span className="rounded-full border border-border bg-background px-2 py-0.5 text-xs text-muted-foreground">
                              {t("dashboard.settingsPage.sessions.authPrefix")}
                              {String(s.authenticationType).replaceAll("-", " ")}
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-1 text-sm text-muted-foreground">
                          {t("dashboard.settingsPage.sessions.createdLabel")}: {new Date(s.createdAt).toLocaleString()}
                        </div>
                        <div className="mt-1 break-all text-xs text-muted-foreground">
                          {s.userAgent ? s.userAgent : t("dashboard.settingsPage.sessions.unknownUserAgent")}
                        </div>
                      </div>

                      {!s.isCurrentSession ? (
                        <button
                          className="inline-flex h-10 items-center justify-center rounded-md border border-destructive/40 bg-destructive/10 px-4 text-sm font-medium text-destructive shadow-sm transition hover:bg-destructive/15"
                          type="button"
                          onClick={async () => {
                            if (!confirm(t("dashboard.settingsPage.sessions.revokeConfirm"))) return;
                            setSessionsStatus(t("dashboard.settingsPage.sessions.revoking"));
                            try {
                              await apiJson<{ ok: true }>(`/api/settings/sessions/${encodeURIComponent(s.id)}`, { method: "DELETE" });
                              await loadSessions();
                              setSessionsStatus(null);
                            } catch (e) {
                              setSessionsStatus(null);
                              setSessionsError(e instanceof Error ? e.message : t("errors.unknown"));
                            }
                          }}
                        >
                          {t("dashboard.settingsPage.sessions.revoke")}
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))
              ) : (
                <div className={STATUS_BOX_CLASS}>{t("dashboard.settingsPage.sessions.none")}</div>
              )}

              {sessionsStatus ? <div className={STATUS_BOX_CLASS}>{sessionsStatus}</div> : null}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
