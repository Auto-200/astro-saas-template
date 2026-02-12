// 这个入口启动 API HTTP + WebSocket 服务，并把原 Hono 路由接到 Bun 运行时。
import type { ServerWebSocket } from "bun";

import { api } from "./api/app";
import { ChatWsHub, type WsData } from "./platform/chat-ws";
import { getRuntimeServices } from "./platform/runtime-env";

type ExecutionCtx = {
  waitUntil(promise: Promise<unknown>): void;
};

const port = Number(process.env.PORT ?? 3000);
const runtime = getRuntimeServices();
const chatHub = new ChatWsHub(runtime.dbPool, runtime.redis, runtime.redisSubscriber);
chatHub.attachSubscriber();

const executionCtx: ExecutionCtx = {
  waitUntil(promise: Promise<unknown>) {
    promise.catch((error) => {
      console.error("[api] background task failed:", error);
    });
  }
};

async function validateWsTicket(sessionId: string) {
  const key = `ws-session:${sessionId}`;
  const fromKv = await runtime.env.KV?.get(key);
  if (!fromKv) return null;
  await runtime.env.KV?.delete(key);

  let userId = "";
  try {
    const parsed = JSON.parse(fromKv) as { userId?: string };
    userId = String(parsed.userId ?? "");
  } catch {
    return null;
  }
  if (!userId) return null;

  const ticket = await runtime.dbPool.query(
    `DELETE FROM ws_session_ticket
      WHERE "sessionId" = $1
        AND "expiresAt" > now()
      RETURNING "userId"`,
    [sessionId]
  );
  const dbUserId = String(ticket.rows[0]?.userId ?? "");
  if (!dbUserId || dbUserId !== userId) return null;
  return userId;
}

Bun.serve<WsData>({
  port,
  async fetch(request, server) {
    const url = new URL(request.url);

    if (url.pathname === "/api/agent/ws/connect") {
      const sessionId = url.searchParams.get("sessionId") ?? "";
      if (!sessionId) {
        return new Response(JSON.stringify({ error: "Missing sessionId" }), {
          status: 400,
          headers: { "content-type": "application/json" }
        });
      }

      const userId = await validateWsTicket(sessionId);
      if (!userId) {
        return new Response(JSON.stringify({ error: "Invalid or expired session" }), {
          status: 401,
          headers: { "content-type": "application/json" }
        });
      }

      const upgraded = server.upgrade(request, {
        data: {
          userId,
          conversationId: null
        }
      });
      if (upgraded) return;

      return new Response(JSON.stringify({ error: "WebSocket upgrade failed" }), {
        status: 400,
        headers: { "content-type": "application/json" }
      });
    }

    return await api.fetch(request, runtime.env, executionCtx as never);
  },
  websocket: {
    async open(ws: ServerWebSocket<WsData>) {
      await chatHub.handleOpen(ws);
    },
    async message(ws: ServerWebSocket<WsData>, message: string | Buffer) {
      await chatHub.handleMessage(ws, message);
    },
    async close(ws: ServerWebSocket<WsData>) {
      await chatHub.handleClose(ws);
    }
  }
});

console.log(`[api] listening on ${port}`);
