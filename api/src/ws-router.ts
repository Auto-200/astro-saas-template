import { wsSessionTicketTable } from "@pkg/db";
import { eq } from "drizzle-orm";
import { createDB } from "@pkg/db";
import type { Env } from "./env";

export const AGENT_WS_CONNECT_PATH = "/api/agent/ws/connect";
export const AGENT_WS_SESSION_PATH = "/api/agent/ws/session";

function isWebSocketUpgrade(request: Request): boolean {
  return request.headers.get("Upgrade")?.toLowerCase() === "websocket";
}

export function isAgentWebSocketConnectRequest(request: Request): boolean {
  const url = new URL(request.url);
  return url.pathname === AGENT_WS_CONNECT_PATH && isWebSocketUpgrade(request);
}

type WsSessionData = {
  userId: string;
  createdAt?: number;
};

async function getUserIdFromD1Ticket(env: Env, sessionId: string): Promise<string | null> {
  if (!env.DB) return null;
  const db = createDB({ DB: env.DB });

  const row = await db.query.wsSessionTicketTable.findFirst({
    where: eq(wsSessionTicketTable.sessionId, sessionId),
    columns: { userId: true, expiresAt: true },
  });

  if (!row?.userId || !row?.expiresAt) return null;

  if (Date.now() >= row.expiresAt.getTime()) {
    await db.delete(wsSessionTicketTable).where(eq(wsSessionTicketTable.sessionId, sessionId));
    return null;
  }

  // One-time usage
  await db.delete(wsSessionTicketTable).where(eq(wsSessionTicketTable.sessionId, sessionId));
  return row.userId;
}

/**
 * Validate the one-time `sessionId` ticket stored in KV and forward the request to the DO instance.
 */
export async function handleAgentWebSocketConnectRequest(request: Request, env: Env): Promise<Response> {
  if (!isWebSocketUpgrade(request)) {
    return new Response("Expected WebSocket upgrade request", { status: 426 });
  }

  const url = new URL(request.url);
  const sessionId = url.searchParams.get("sessionId");
  if (!sessionId) return new Response("Missing sessionId", { status: 400 });

  const kv = env.KV;
  let userId: string | null = null;

  if (kv) {
    const sessionKey = `ws-session:${sessionId}`;
    const sessionValue = await kv.get(sessionKey);
    if (sessionValue) {
      const sessionData = JSON.parse(sessionValue) as WsSessionData;
      userId = sessionData.userId ?? null;
      await kv.delete(sessionKey);
    }
  }

  if (!userId) {
    userId = await getUserIdFromD1Ticket(env, sessionId);
  }

  if (!userId) return new Response("Session not found or expired", { status: 404 });

  const namespace = env.AGENT_CONVERSATION_WS;
  if (!namespace) {
    console.error("[WS Route] AGENT_CONVERSATION_WS binding not found");
    return new Response("Service unavailable", { status: 503 });
  }

  const doId = namespace.idFromName(userId);
  const doStub = namespace.get(doId);

  const headers = new Headers(request.headers);
  headers.set("x-agent-user-id", userId);
  const forwardedRequest = new Request(request, { headers });

  return doStub.fetch(forwardedRequest);
}

