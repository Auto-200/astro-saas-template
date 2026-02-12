import type { Context } from "hono";
import { getCookie } from "hono/cookie";
import { HTTPException } from "hono/http-exception";
import type { Env } from "../../env";
import { decodeSessionCookie, validateSessionToken, type KVSession } from "./session";
import { addFreeMonthlyCreditsIfNeeded } from "./credits";

export async function requireSession(c: Context<{ Bindings: Env }>): Promise<KVSession> {
  const cookie = getCookie(c, "session");
  if (!cookie) throw new HTTPException(401, { message: "Unauthorized" });

  const decoded = decodeSessionCookie(cookie);
  if (!decoded) throw new HTTPException(401, { message: "Unauthorized" });

  const session = await validateSessionToken({
    env: c.env,
    request: c.req.raw,
    token: decoded.token,
    userId: decoded.userId,
  }).catch(() => null);

  if (!session) throw new HTTPException(401, { message: "Unauthorized" });

  // Keep credits fresh (monthly refresh) and avoid stale balances in sessions.
  try {
    const updatedCredits = await addFreeMonthlyCreditsIfNeeded({ env: c.env, session });
    if (typeof updatedCredits === "number" && session.user) {
      session.user.currentCredits = updatedCredits;
    }
  } catch (error) {
    console.warn("[credits] monthly refresh check failed:", error);
  }

  return session;
}
