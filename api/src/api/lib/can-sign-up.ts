import type { Env } from "../../env";
import { isProd } from "./runtime-flags";

type ValidatorResult = {
  success: boolean;
  isDisposable: boolean;
};

type DebounceResponse = { disposable: string };

async function checkWithDebounce(email: string): Promise<ValidatorResult> {
  try {
    const res = await fetch(`https://disposable.debounce.io/?email=${encodeURIComponent(email)}`);
    if (!res.ok) {
      console.error("[signup] debounce.io error:", res.status);
      return { success: false, isDisposable: false };
    }
    const data = (await res.json().catch(() => null)) as DebounceResponse | null;
    return { success: true, isDisposable: data?.disposable === "true" };
  } catch (error) {
    console.error("[signup] debounce.io check failed:", error);
    return { success: false, isDisposable: false };
  }
}

type MailcheckResponse = { disposable: boolean };

async function checkWithMailcheck(email: string): Promise<ValidatorResult> {
  try {
    const res = await fetch(`https://api.mailcheck.ai/email/${encodeURIComponent(email)}`);
    if (!res.ok) {
      console.error("[signup] mailcheck.ai error:", res.status);
      return { success: false, isDisposable: false };
    }
    const data = (await res.json().catch(() => null)) as MailcheckResponse | null;
    return { success: true, isDisposable: Boolean(data?.disposable) };
  } catch (error) {
    console.error("[signup] mailcheck.ai check failed:", error);
    return { success: false, isDisposable: false };
  }
}

export async function canSignUp(params: { env: Env; email: string; skipDisposableEmailCheck?: boolean }) {
  // Match reference behavior: only enforce in production.
  if (!isProd(params.env)) return;
  if (params.skipDisposableEmailCheck) return;

  const validators = [checkWithDebounce, checkWithMailcheck];
  for (const validator of validators) {
    const result = await validator(params.email);
    if (!result.success) continue;
    if (result.isDisposable) throw new Error("Disposable email addresses are not allowed");
    return;
  }

  throw new Error("Unable to verify email address at this time. Please try again later.");
}

