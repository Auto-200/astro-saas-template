import type { Env } from "../../env";
import { isTurnstileEnabled } from "./runtime-flags";

type TurnstileResponse = {
  success: boolean;
  "error-codes"?: string[];
};

export async function validateTurnstileToken(params: { env: Env; token: string }) {
  if (!isTurnstileEnabled(params.env)) return true;

  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        secret: params.env.TURNSTILE_SECRET_KEY,
        response: params.token,
      }),
    });

    if (!res.ok) {
      console.error("[turnstile] request failed:", res.status, res.statusText);
      return false;
    }

    const text = await res.text().catch(() => "");
    if (!text) return false;

    const data = JSON.parse(text) as TurnstileResponse;
    return Boolean(data?.success);
  } catch (error) {
    console.error("[turnstile] verification failed:", error);
    return false;
  }
}

