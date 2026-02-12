// 这个模块统一处理 web 侧 SSR 请求 API，避免页面直接连数据库或对象存储。
function trimTrailingSlash(value: string) {
  return value.endsWith("/") ? value.slice(0, -1) : value;
}

export function getApiBase(request: Request) {
  const internal = process.env.INTERNAL_SITE_URL;
  if (internal) return trimTrailingSlash(internal);

  const site = process.env.SITE_URL;
  if (site) return trimTrailingSlash(site);

  return trimTrailingSlash(new URL(request.url).origin);
}

function buildHeaders(request: Request) {
  const headers = new Headers();
  const cookie = request.headers.get("cookie");
  if (cookie) {
    headers.set("cookie", cookie);
  }
  return headers;
}

export async function fetchApi(request: Request, path: string, init?: RequestInit) {
  const base = getApiBase(request);
  const headers = buildHeaders(request);
  if (init?.headers) {
    new Headers(init.headers).forEach((value, key) => headers.set(key, value));
  }

  return await fetch(`${base}${path}`, {
    ...init,
    headers
  });
}

export async function fetchApiJson<T>(request: Request, path: string, init?: RequestInit): Promise<T | null> {
  const response = await fetchApi(request, path, init).catch(() => null);
  if (!response?.ok) return null;
  return (await response.json().catch(() => null)) as T | null;
}
