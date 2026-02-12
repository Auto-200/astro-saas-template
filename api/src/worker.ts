import { App } from "astro/app";
import { handle } from "@astrojs/cloudflare/handler";
import type { SSRManifest } from "astro";

import type { Env } from "./env";
import { api } from "./api/app";
import {
  isAgentWebSocketConnectRequest,
  handleAgentWebSocketConnectRequest,
} from "./ws-router";
import { AgentConversationWS } from "./durable-objects/agent-conversation-ws";

function isPublicCacheableRequest(request: Request) {
  if (request.method !== "GET") return false;
  const url = new URL(request.url);

  // Blog pages are public SEO content.
  if (url.pathname === "/llms.txt") return true;
  if (url.pathname === "/rss.xml") return true;
  if (url.pathname === "/sitemap.xml") return true;
  if (url.pathname === "/robots.txt") return true;
  if (url.pathname === "/blog" || url.pathname.startsWith("/blog/"))
    return true;
  if (url.pathname === "/zh/blog" || url.pathname.startsWith("/zh/blog/"))
    return true;
  if (url.pathname === "/ja/blog" || url.pathname.startsWith("/ja/blog/"))
    return true;
  return false;
}

const authCookieHints = [
  "session=",
  "auth=",
  "token=",
  "jwt=",
  "__host-session",
  "__secure-session",
];

function isAuthenticatedRequest(request: Request) {
  if (request.headers.has("authorization")) return true;

  const cookie = (request.headers.get("cookie") ?? "").toLowerCase();
  return authCookieHints.some((hint) => cookie.includes(hint));
}

const trackingParams = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "fbclid",
  "gclid",
  "ref",
]);
const cacheableParams = new Set([
  "page",
  "tag",
  "category",
  "q",
  "lang",
  "locale",
]);

let cachedVersion: { value: string; expiresAt: number } | null = null;
const VERSION_CACHE_TTL_MS = 60_000;

async function getContentVersion(env: Env): Promise<string> {
  if (cachedVersion && cachedVersion.expiresAt > Date.now())
    return cachedVersion.value;

  if (!env.KV) {
    cachedVersion = {
      value: "0.0",
      expiresAt: Date.now() + VERSION_CACHE_TTL_MS,
    };
    return cachedVersion.value;
  }

  const [blogVersion, seoVersion] = await Promise.all([
    env.KV.get("blog:version").catch(() => null),
    env.KV.get("seo:version").catch(() => null),
  ]);

  const value = `${blogVersion ?? "0"}.${seoVersion ?? "0"}`;
  cachedVersion = { value, expiresAt: Date.now() + VERSION_CACHE_TTL_MS };
  return value;
}

async function maybeServeFromCache(params: {
  request: Request;
  env: Env;
  context: ExecutionContext;
  next: () => Promise<Response>;
}) {
  if (!isPublicCacheableRequest(params.request)) return params.next();
  if (isAuthenticatedRequest(params.request)) return params.next();

  const version = await getContentVersion(params.env);
  const url = new URL(params.request.url);

  // Avoid cache key mismatches: include known business queries (e.g. page/tag/q) in the cache key;
  // if an unknown query param is present, skip caching entirely.
  const cacheKeyUrl = new URL(url.origin + url.pathname);
  for (const [key, value] of url.searchParams) {
    const lower = key.toLowerCase();
    if (trackingParams.has(lower)) continue;
    if (!cacheableParams.has(lower)) return params.next();
    cacheKeyUrl.searchParams.append(key, value);
  }

  cacheKeyUrl.searchParams.set("__v", version);

  const cacheKey = new Request(cacheKeyUrl.toString(), { method: "GET" });

  const cache = await caches.open("default");
  const cached = await cache.match(cacheKey);
  if (cached) return cached;

  const res = await params.next();
  if (!res.ok) return res;

  const contentType = res.headers.get("content-type") ?? "";
  const isHtmlOrXml =
    contentType.includes("text/html") ||
    contentType.includes("application/xml") ||
    contentType.includes("text/xml");
  if (!isHtmlOrXml) return res;

  // Never cache responses that set cookies.
  if (res.headers.has("set-cookie")) return res;

  const headers = new Headers(res.headers);
  if (!headers.has("cache-control")) {
    headers.set(
      "cache-control",
      "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400",
    );
  }

  const cacheable = new Response(res.body, { status: res.status, headers });
  params.context.waitUntil(cache.put(cacheKey, cacheable.clone()));
  return cacheable;
}

export function createExports(manifest: SSRManifest) {
  const app = new App(manifest);

  const fetch = async (
    request: Request,
    env: Env,
    context: ExecutionContext,
  ): Promise<Response> => {
    if (isAgentWebSocketConnectRequest(request)) {
      return handleAgentWebSocketConnectRequest(request, env);
    }

    const url = new URL(request.url);
    if (
      url.pathname.startsWith("/api/") ||
      url.pathname.startsWith("/media/")
    ) {
      return api.fetch(request, env, context);
    }

    return maybeServeFromCache({
      request,
      env,
      context,
      next: () =>
        handle(manifest, app, request as any, env as any, context as any),
    });
  };

  return {
    default: { fetch },
    AgentConversationWS,
  };
}
