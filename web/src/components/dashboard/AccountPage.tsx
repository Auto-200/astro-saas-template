import React, { useState } from "react";
import { useT } from "../i18n/I18nProvider";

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
const CARD_CLASS = "rounded-xl border border-border bg-card p-5 text-card-foreground shadow-sm";
const ERROR_BOX_CLASS = "rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive";
const STATUS_BOX_CLASS = "rounded-md border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground";

export default function AccountPage(props: { currentEmail: string | null }) {
  const t = useT();
  const apiJson = useApiJson();

  const [email, setEmail] = useState(props.currentEmail ?? "");
  const [emailPassword, setEmailPassword] = useState("");
  const [emailStatus, setEmailStatus] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [isSavingEmail, setIsSavingEmail] = useState(false);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordStatus, setPasswordStatus] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [isSavingPassword, setIsSavingPassword] = useState(false);

  const [deletePassword, setDeletePassword] = useState("");
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  return (
    <div className="space-y-6">
      <div className={CARD_CLASS}>
        <div className="text-sm font-semibold">{t("dashboard.account.emailTitle")}</div>
        <div className="mt-1 text-sm text-muted-foreground">{t("dashboard.account.emailHint")}</div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="grid gap-2 sm:col-span-2">
            <label className="text-xs font-semibold">{t("dashboard.account.newEmail")}</label>
            <input className={INPUT_CLASS} value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
          </div>
          <div className="grid gap-2 sm:col-span-2">
            <label className="text-xs font-semibold">{t("dashboard.account.currentPassword")}</label>
            <input
              className={INPUT_CLASS}
              value={emailPassword}
              onChange={(e) => setEmailPassword(e.target.value)}
              type="password"
              autoComplete="current-password"
            />
          </div>
        </div>

        {emailError ? <div className={classNames("mt-4", ERROR_BOX_CLASS)}>{emailError}</div> : null}
        {emailStatus ? <div className={classNames("mt-4", STATUS_BOX_CLASS)}>{emailStatus}</div> : null}

        <div className="mt-4">
          <button
            className={BUTTON_PRIMARY_CLASS}
            disabled={isSavingEmail || !email.trim() || !emailPassword.trim()}
            onClick={async () => {
              setIsSavingEmail(true);
              setEmailError(null);
              setEmailStatus(null);
              try {
                await apiJson<{ ok: true }>("/api/settings/change-email", {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ newEmail: email.trim(), currentPassword: emailPassword }),
                });
                setEmailStatus(t("dashboard.account.emailSent"));
              } catch (e) {
                setEmailError(e instanceof Error ? e.message : t("dashboard.account.emailFailed"));
              } finally {
                setIsSavingEmail(false);
              }
            }}
          >
            {isSavingEmail ? t("dashboard.account.saving") : t("dashboard.account.sendVerify")}
          </button>
          <div className="mt-2 text-xs text-muted-foreground">{t("dashboard.account.emailDevTip")}</div>
        </div>
      </div>

      <div className={CARD_CLASS}>
        <div className="text-sm font-semibold">{t("dashboard.account.passwordTitle")}</div>
        <div className="mt-1 text-sm text-muted-foreground">{t("dashboard.account.passwordHint")}</div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="grid gap-2 sm:col-span-2">
            <label className="text-xs font-semibold">{t("dashboard.account.currentPassword")}</label>
            <input
              className={INPUT_CLASS}
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              type="password"
              autoComplete="current-password"
            />
          </div>
          <div className="grid gap-2">
            <label className="text-xs font-semibold">{t("dashboard.account.newPassword")}</label>
            <input
              className={INPUT_CLASS}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              type="password"
              autoComplete="new-password"
            />
          </div>
          <div className="grid gap-2">
            <label className="text-xs font-semibold">{t("dashboard.account.confirmPassword")}</label>
            <input
              className={INPUT_CLASS}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              type="password"
              autoComplete="new-password"
            />
          </div>
        </div>

        {passwordError ? <div className={classNames("mt-4", ERROR_BOX_CLASS)}>{passwordError}</div> : null}
        {passwordStatus ? <div className={classNames("mt-4", STATUS_BOX_CLASS)}>{passwordStatus}</div> : null}

        <div className="mt-4">
          <button
            className={BUTTON_PRIMARY_CLASS}
            disabled={
              isSavingPassword ||
              !currentPassword.trim() ||
              !newPassword.trim() ||
              newPassword.length < 6 ||
              newPassword !== confirmPassword
            }
            onClick={async () => {
              setIsSavingPassword(true);
              setPasswordError(null);
              setPasswordStatus(null);
              if (newPassword !== confirmPassword) {
                setPasswordError(t("dashboard.account.passwordMismatch"));
                setIsSavingPassword(false);
                return;
              }
              try {
                await apiJson<{ ok: true }>("/api/settings/change-password", {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ currentPassword, newPassword }),
                });
                setPasswordStatus(t("dashboard.account.passwordSaved"));
                setCurrentPassword("");
                setNewPassword("");
                setConfirmPassword("");
              } catch (e) {
                setPasswordError(e instanceof Error ? e.message : t("dashboard.account.passwordFailed"));
              } finally {
                setIsSavingPassword(false);
              }
            }}
          >
            {isSavingPassword ? t("dashboard.account.saving") : t("dashboard.account.updatePassword")}
          </button>
        </div>
      </div>

      <div className={CARD_CLASS}>
        <div className="text-sm font-semibold text-destructive">{t("dashboard.account.deleteTitle")}</div>
        <div className="mt-1 text-sm text-muted-foreground">{t("dashboard.account.deleteHint")}</div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="grid gap-2 sm:col-span-2">
            <label className="text-xs font-semibold">{t("dashboard.account.currentPassword")}</label>
            <input
              className={INPUT_CLASS}
              value={deletePassword}
              onChange={(e) => setDeletePassword(e.target.value)}
              type="password"
              autoComplete="current-password"
            />
          </div>
        </div>

        {deleteError ? <div className={classNames("mt-4", ERROR_BOX_CLASS)}>{deleteError}</div> : null}

        <div className="mt-4 flex justify-end">
          <button
            className={classNames(
              "inline-flex h-10 items-center justify-center rounded-md px-4 text-sm font-medium shadow-sm transition focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
              isDeleting ? "bg-muted text-muted-foreground" : "bg-destructive text-destructive-foreground hover:opacity-90"
            )}
            disabled={isDeleting || !deletePassword.trim()}
            onClick={async () => {
              if (!confirm(t("dashboard.account.deleteConfirm"))) return;
              setIsDeleting(true);
              setDeleteError(null);
              try {
                await apiJson<{ ok: true }>("/api/settings/delete-account", {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ currentPassword: deletePassword }),
                });
                window.location.href = "/sign-in";
              } catch (e) {
                setDeleteError(e instanceof Error ? e.message : t("dashboard.account.deleteFailed"));
              } finally {
                setIsDeleting(false);
              }
            }}
          >
            {isDeleting ? t("dashboard.account.deleting") : t("dashboard.account.deleteCta")}
          </button>
        </div>
      </div>
    </div>
  );
}
