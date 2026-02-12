// 这个模块提供基于 Redis Pub/Sub 的 Chat WebSocket 处理，支持单机和多实例广播。
import { createId } from "@paralleldrive/cuid2";
import type { ServerWebSocket } from "bun";
import type Redis from "ioredis";
import type { Pool } from "pg";

import { WS_PROTOCOL_VERSION, type UIMessage } from "../types/websocket-message";

type WsData = {
  userId: string;
  conversationId: string | null;
};

type WsMessage = {
  version?: string;
  namespace?: string;
  type?: string;
  payload?: Record<string, unknown>;
};

type PublishEnvelope = {
  channel: string;
  message: Record<string, unknown>;
};

function channelOf(conversationId: string) {
  return `chat:conversation:${conversationId}`;
}

function asJson(message: Record<string, unknown>) {
  return JSON.stringify(message);
}

function now() {
  return Date.now();
}

function createSystemError(message: string, code: "UNAUTHORIZED" | "NOT_FOUND" | "INTERNAL_ERROR" | "INVALID_MESSAGE" = "INTERNAL_ERROR") {
  return {
    version: WS_PROTOCOL_VERSION,
    namespace: "system",
    type: "error",
    timestamp: now(),
    payload: { code, message }
  };
}

function toUiMessage(params: { id: string; role: "user" | "assistant" | "system"; content: string }): UIMessage {
  return {
    id: params.id,
    role: params.role,
    parts: [{ type: "text", text: params.content }]
  };
}

async function resolveConversation(params: { pool: Pool; conversationRef: string; userId: string }) {
  const result = await params.pool.query(
    `SELECT id, "durableObjectId"
       FROM agent_conversation
      WHERE ("id" = $1 OR "durableObjectId" = $1) AND "userId" = $2
      LIMIT 1`,
    [params.conversationRef, params.userId]
  );
  return result.rows[0] as { id: string; durableObjectId: string } | undefined;
}

async function insertMessage(params: {
  pool: Pool;
  conversationId: string;
  role: "user" | "assistant" | "system";
  content: string;
}) {
  const id = `amsg_${createId()}`;
  const parts = JSON.stringify([{ type: "text", text: params.content }]);
  await params.pool.query(
    `INSERT INTO agent_message ("id", "conversationId", "role", "content", "parts")
     VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [id, params.conversationId, params.role, params.content, parts]
  );
  await params.pool.query(
    `UPDATE agent_conversation
        SET "updatedAt" = now()
      WHERE "id" = $1`,
    [params.conversationId]
  );
  return toUiMessage({ id, role: params.role, content: params.content });
}

async function publish(redis: Redis, payload: PublishEnvelope) {
  await redis.publish(payload.channel, asJson(payload.message));
}

async function runAssistant(params: {
  pool: Pool;
  redis: Redis;
  conversationDbId: string;
  conversationRef: string;
  prompt: string;
}) {
  const assistantMessageId = `amsg_${createId()}`;
  await publish(params.redis, {
    channel: channelOf(params.conversationRef),
    message: {
      version: WS_PROTOCOL_VERSION,
      namespace: "chat",
      type: "start",
      timestamp: now(),
      payload: {
        conversationId: params.conversationRef,
        messageId: assistantMessageId
      }
    }
  });

  const assistantText = `收到：${params.prompt}`;
  const parts = JSON.stringify([{ type: "text", text: assistantText }]);
  await params.pool.query(
    `INSERT INTO agent_message ("id", "conversationId", "role", "content", "parts")
     VALUES ($1, $2, 'assistant', $3, $4::jsonb)`,
    [assistantMessageId, params.conversationDbId, assistantText, parts]
  );
  await params.pool.query(
    `UPDATE agent_conversation
        SET "updatedAt" = now()
      WHERE "id" = $1`,
    [params.conversationDbId]
  );

  await publish(params.redis, {
    channel: channelOf(params.conversationRef),
    message: {
      version: WS_PROTOCOL_VERSION,
      namespace: "chat",
      type: "end",
      timestamp: now(),
      payload: {
        conversationId: params.conversationRef,
        message: toUiMessage({ id: assistantMessageId, role: "assistant", content: assistantText })
      }
    }
  });
}

export class ChatWsHub {
  private readonly localChannels = new Map<string, Set<ServerWebSocket<WsData>>>();
  private readonly subscriberRefs = new Map<string, number>();
  private attached = false;

  constructor(
    private readonly pool: Pool,
    private readonly publisher: Redis,
    private readonly subscriber: Redis
  ) {}

  attachSubscriber() {
    if (this.attached) return;
    this.attached = true;
    this.subscriber.on("message", (channel, raw) => {
      const connections = this.localChannels.get(channel);
      if (!connections?.size) return;
      for (const ws of connections) {
        if (ws.readyState !== 1) continue;
        ws.send(raw);
      }
    });
  }

  private async subscribeChannel(channel: string) {
    const count = this.subscriberRefs.get(channel) ?? 0;
    if (count === 0) {
      await this.subscriber.subscribe(channel);
    }
    this.subscriberRefs.set(channel, count + 1);
  }

  private async unsubscribeChannel(channel: string) {
    const count = this.subscriberRefs.get(channel) ?? 0;
    if (count <= 1) {
      this.subscriberRefs.delete(channel);
      await this.subscriber.unsubscribe(channel);
      return;
    }
    this.subscriberRefs.set(channel, count - 1);
  }

  async handleOpen(ws: ServerWebSocket<WsData>) {
    ws.data.conversationId = null;
    ws.send(
      asJson({
        version: WS_PROTOCOL_VERSION,
        namespace: "system",
        type: "welcome",
        timestamp: now(),
        payload: {
          serverVersion: "docker-v1",
          conversationId: "",
          capabilities: ["join", "send"]
        }
      })
    );
  }

  async handleClose(ws: ServerWebSocket<WsData>) {
    const conversationId = ws.data.conversationId;
    if (!conversationId) return;
    const channel = channelOf(conversationId);
    const connections = this.localChannels.get(channel);
    if (connections) {
      connections.delete(ws);
      if (!connections.size) this.localChannels.delete(channel);
    }
    await this.unsubscribeChannel(channel);
  }

  async handleMessage(ws: ServerWebSocket<WsData>, raw: string | Buffer) {
    let message: WsMessage;
    try {
      message = JSON.parse(String(raw)) as WsMessage;
    } catch {
      ws.send(asJson(createSystemError("Invalid JSON payload", "INVALID_MESSAGE")));
      return;
    }

    if (message.version !== WS_PROTOCOL_VERSION) {
      ws.send(asJson(createSystemError("Unsupported protocol version", "INVALID_MESSAGE")));
      return;
    }
    if (message.namespace !== "chat") return;

    if (message.type === "join") {
      const conversationRef = String(message.payload?.conversationId ?? "").trim();
      if (!conversationRef) {
        ws.send(asJson(createSystemError("conversationId is required", "INVALID_MESSAGE")));
        return;
      }
      const conversation = await resolveConversation({
        pool: this.pool,
        conversationRef,
        userId: ws.data.userId
      });
      if (!conversation) {
        ws.send(asJson(createSystemError("Conversation not found", "NOT_FOUND")));
        return;
      }

      const channel = channelOf(conversation.durableObjectId);
      const previousConversation = ws.data.conversationId;
      if (previousConversation && previousConversation !== conversation.durableObjectId) {
        const previousChannel = channelOf(previousConversation);
        const previousConnections = this.localChannels.get(previousChannel);
        if (previousConnections) {
          previousConnections.delete(ws);
          if (!previousConnections.size) this.localChannels.delete(previousChannel);
        }
        await this.unsubscribeChannel(previousChannel);
      }

      let currentConnections = this.localChannels.get(channel);
      if (!currentConnections) {
        currentConnections = new Set();
        this.localChannels.set(channel, currentConnections);
      }
      if (!currentConnections.has(ws)) {
        currentConnections.add(ws);
        await this.subscribeChannel(channel);
      }
      ws.data.conversationId = conversation.durableObjectId;
      return;
    }

    if (message.type !== "send") return;

    const conversationRef = String(message.payload?.conversationId ?? ws.data.conversationId ?? "").trim();
    const content = String(message.payload?.content ?? "").trim();
    if (!conversationRef || !content) {
      ws.send(asJson(createSystemError("conversationId and content are required", "INVALID_MESSAGE")));
      return;
    }

    const conversation = await resolveConversation({
      pool: this.pool,
      conversationRef,
      userId: ws.data.userId
    });
    if (!conversation) {
      ws.send(asJson(createSystemError("Conversation not found", "NOT_FOUND")));
      return;
    }

    const userMessage = await insertMessage({
      pool: this.pool,
      conversationId: conversation.id,
      role: "user",
      content
    });

    await publish(this.publisher, {
      channel: channelOf(conversation.durableObjectId),
      message: {
        version: WS_PROTOCOL_VERSION,
        namespace: "chat",
        type: "message",
        timestamp: now(),
        payload: {
          conversationId: conversation.durableObjectId,
          message: userMessage
        }
      }
    });

    await runAssistant({
      pool: this.pool,
      redis: this.publisher,
      conversationDbId: conversation.id,
      conversationRef: conversation.durableObjectId,
      prompt: content
    });
  }
}

export type { WsData };
