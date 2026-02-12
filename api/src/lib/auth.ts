import type { Env } from "../env";
import { decodeSessionCookie, SESSION_COOKIE_NAME, validateSessionToken, type KVSession } from "../api/lib/session";
import { parseCookieHeader } from "./cookies";

export type AuthedUser = {
  userId: string;
  session: KVSession;
};

export async function getUserFromRequest(params: {
  env: Env;
  request: Request;
}): Promise<AuthedUser | null> {
  const cookieHeader = params.request.headers.get("cookie") ?? "";
  const cookies = parseCookieHeader(cookieHeader);
  const raw = cookies[SESSION_COOKIE_NAME];
  if (!raw) return null;

  const decoded = decodeSessionCookie(raw);
  if (!decoded) return null;

  const session = await validateSessionToken({
    env: params.env,
    request: params.request,
    token: decoded.token,
    userId: decoded.userId,
  }).catch(() => null);
  if (!session) return null;

  return { userId: decoded.userId, session };
}
