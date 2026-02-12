// 这个模块通过 API 读取会话，不让 web 直接访问 Redis。
type KVSession = {
  id: string;
  user: {
    id: string;
    role: string;
    [key: string]: unknown;
  };
  [key: string]: unknown;
};

export type AuthedUser = {
  userId: string;
  session: KVSession;
};

function getApiBase(request: Request) {
  const internal = process.env.INTERNAL_SITE_URL;
  if (internal) return internal;
  const site = process.env.SITE_URL;
  if (site) return site;
  return new URL(request.url).origin;
}

export async function getUserFromRequest(params: {
  request: Request;
}): Promise<AuthedUser | null> {
  const cookie = params.request.headers.get("cookie") ?? "";
  if (!cookie) return null;

  const url = `${getApiBase(params.request)}/api/session`;
  const response = await fetch(url, {
    method: "GET",
    headers: {
      cookie
    }
  }).catch(() => null);

  if (!response?.ok) return null;
  const payload = await response.json().catch(() => null);
  const session = payload?.session as KVSession | null | undefined;
  if (!session?.user?.id) return null;

  return {
    userId: session.user.id,
    session
  };
}
