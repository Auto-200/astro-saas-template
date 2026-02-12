// Split dev WS Worker: only handles Chat WebSocket/Durable Object routing (no Astro build needed).

import type { Env } from "./env";
import { AgentConversationWS } from "./durable-objects/agent-conversation-ws";
import {
  AGENT_WS_CONNECT_PATH,
  AGENT_WS_SESSION_PATH,
  handleAgentWebSocketConnectRequest,
  isAgentWebSocketConnectRequest,
} from "./ws-router";
import { createDB, wsSessionTicketTable } from "@pkg/db";

function json(data: unknown, init?: ResponseInit) {
  return new Response(JSON.stringify(data), {
    ...init,
    headers: {
      "content-type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
}

const WS_AUTH_TIMEOUT_MS = 5_000;

function isSameOriginOrAllowed(
  base: string | undefined,
  requestOrigin: string,
): boolean {
  if (!base) return false;
  try {
    const target = new URL(base);
    const req = new URL(requestOrigin);

    // Production: https and same-origin only.
    if (target.protocol === "https:" && target.host === req.host) return true;

    // Dev: allow local loopback (http://localhost / 127.0.0.1).
    if (
      target.protocol === "http:" &&
      (target.hostname === "localhost" || target.hostname.startsWith("127."))
    )
      return true;
    return false;
  } catch {
    return false;
  }
}

async function getUserIdFromWebServer(params: {
  env: Env;
  request: Request;
}): Promise<string | null> {
  const cookie = params.request.headers.get("cookie") ?? "";
  if (!cookie) return null;

  const base = params.env.WS_AUTH_TARGET;
  if (!isSameOriginOrAllowed(base, params.request.url)) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), WS_AUTH_TIMEOUT_MS);

  try {
    const url = new URL("/api/me", base).toString();
    const res = await fetch(url, {
      method: "GET",
      headers: { cookie },
      signal: controller.signal,
    }).catch(() => null);
    if (!res || !res.ok) return null;

    const data = (await res.json().catch(() => null)) as {
      user?: { id?: unknown };
    } | null;
    const userId = data?.user?.id;
    if (typeof userId !== "string" || !userId) return null;
    return userId;
  } finally {
    clearTimeout(timer);
  }
}

async function handleWsSession(request: Request, env: Env): Promise<Response> {
  // Basic CSRF protection: require same-origin and a cookie.
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (!origin || !host || !origin.toLowerCase().includes(host.toLowerCase())) {
    return json({ error: "Unauthorized" }, { status: 401 });
  }

  const userId = await getUserIdFromWebServer({ env, request });
  if (!userId) return json({ error: "Unauthorized" }, { status: 401 });

  if (!env.DB) return json({ error: "DB not configured" }, { status: 500 });

  const db = createDB({ DB: env.DB });
  const now = Date.now();

  const sessionId = crypto.randomUUID();
  await db.insert(wsSessionTicketTable).values({
    sessionId,
    userId,
    createdAt: new Date(now),
    expiresAt: new Date(now + 3600 * 1000),
  });

  // Prevent unbounded growth: asynchronously clean up expired tickets.
  request.signal?.throwIfAborted?.();
  // Async cleanup to avoid table growth (non-blocking).
  db.delete(wsSessionTicketTable)
    .where(wsSessionTicketTable.expiresAt.lt(new Date(now - 3600 * 1000)))
    .catch(() => {});

  return json({ sessionId });
}

export default {
  async fetch(
    request: Request,
    env: Env,
    _context: ExecutionContext,
  ): Promise<Response> {
    if (isAgentWebSocketConnectRequest(request)) {
      return handleAgentWebSocketConnectRequest(request, env);
    }

    const url = new URL(request.url);
    if (url.pathname === AGENT_WS_CONNECT_PATH) {
      return new Response("Expected WebSocket upgrade request", {
        status: 426,
      });
    }

    if (url.pathname === AGENT_WS_SESSION_PATH && request.method === "POST") {
      return handleWsSession(request, env);
    }

    return new Response("Not Found", { status: 404 });
  },
};

export { AgentConversationWS };
