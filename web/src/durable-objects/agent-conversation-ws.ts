import { DurableObject } from "cloudflare:workers";
import type { ClientMessage, ServerMessage, ChatClientMessage, UIMessage } from "../types/websocket-message";
import { WS_PROTOCOL_VERSION, isValidMessage } from "../types/websocket-message";
import { getDBFromEnv } from "../db";
import { agentConversationTable, agentMessageTable } from "@pkg/db";
import { eq, desc } from "drizzle-orm";
import { ConversationCache } from "./conversation-cache";
import type { Env } from "../env";

/**
 * Agent Conversation WebSocket Durable Object
 *
 * Responsibilities:
 * - WebSocket connection management (native Durable Object WebSocket)
 * - Message routing and broadcast
 * - Coordinating AI streaming responses (OpenAI-compatible API)
 * - Persisting messages to D1
 */
export class AgentConversationWS extends DurableObject<Env> {
  private userId: string;
  private connections: Set<WebSocket>;
  // Cache conversationId -> dbId mapping.
  private conversationDbIds: Map<string, string> = new Map();
  // LRU cache manager.
  private conversationCache: ConversationCache;
  // Track active connections per conversation (conversationId -> Set<WebSocket>).
  private conversationConnections: Map<string, Set<WebSocket>> = new Map();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // When using `idFromName(userId)`, `ctx.id.name` is set to userId.
    // Fall back to `toString()` to support cases like `newUniqueId()`.
    this.userId = ctx.id.name ?? ctx.id.toString();
    this.connections = new Set();
    // Initialize cache using DO storage.
    this.conversationCache = new ConversationCache(ctx.storage);

    // Periodically log cache stats (every 5 minutes).
    setInterval(async () => {
      const stats = await this.conversationCache.getStats();
      console.log(`[DO Cache Stats] Conversations: ${stats.conversationCount}, Total Messages: ${stats.totalMessages}, Storage Hits: ${stats.storageHits}, D1 Hits: ${stats.d1Hits}`);
    }, 5 * 60 * 1000);
  }

  async fetch(request: Request) {
    // Validate WebSocket upgrade request.
    const upgrade = request.headers.get("Upgrade");
    if (!upgrade || upgrade.toLowerCase() !== "websocket") {
      return new Response("Expected WebSocket upgrade request", {
        status: 426,
      });
    }

    // Validate the sessionId ticket.
    const url = new URL(request.url);
    const sessionId = url.searchParams.get("sessionId");
    if (!sessionId) {
      return new Response("Missing sessionId", { status: 401 });
    }

    // When routed through our Worker, it will attach the resolved userId as an
    // internal header. This avoids relying on KV in local split dev mode where
    // Next dev and wrangler dev don't share KV state.
    const routedUserId = request.headers.get("x-agent-user-id");
    if (routedUserId) {
      // In local dev, `ctx.id.name` may not always be populated reliably, so we
      // trust the routing layer (which selects the DO via `idFromName(userId)`)
      // and align our internal userId with the routed value.
      this.userId = routedUserId;
      // Routing layer already validated and (best-effort) consumed the ticket.
    } else {
      const kv = this.env.KV;
      if (!kv) {
        console.error("[DO] KV store is not configured.");
        return new Response("Internal Server Error: KV not configured", { status: 500 });
      }

      const sessionKey = `ws-session:${sessionId}`;
      const sessionDataStr = await kv.get(sessionKey);

      if (!sessionDataStr) {
        return new Response("Invalid or expired WebSocket session", { status: 401 });
      }

      // If the ticket contains userId, ensure it matches this DO instance to prevent incorrect routing.
      try {
        const sessionData = JSON.parse(sessionDataStr) as { userId?: string };
        if (sessionData.userId && sessionData.userId !== this.userId) {
          return new Response("Invalid WebSocket session", { status: 401 });
        }
      } catch {
        // ignore malformed data; deletion below still prevents replay
      }

      // Consume the ticket immediately to prevent replay.
      await kv.delete(sessionKey);
    }

    // Create a WebSocket pair.
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    // Accept the WebSocket connection.
    this.ctx.acceptWebSocket(server);
    this.connections.add(server);

    // Send welcome message.
    this.sendToConnection(server, {
      version: WS_PROTOCOL_VERSION,
      namespace: "system",
      type: "welcome",
      timestamp: Date.now(),
      payload: {
        serverVersion: "1.0.0",
        conversationId: "", // Initial connection has no specific conversationId.
        capabilities: ["chat"],
      },
    });

    // Return 101 to complete the WebSocket upgrade.
    return new Response(null, {
      status: 101,
      webSocket: client,
    });
  }

  async webSocketMessage(connection: WebSocket, message: string | ArrayBuffer) {
    try {
      if (typeof message !== "string") {
        this.sendInvalidMessage(connection, "Only string messages are supported");
        return;
      }

      const data = JSON.parse(message);
      if (!isValidMessage(data)) {
        this.sendInvalidMessage(connection, "Invalid message format");
        return;
      }

      await this.handleMessage(connection, data as ClientMessage);
    } catch (error) {
      console.error("[DO] Message error:", error);
      this.sendToConnection(connection, {
        version: WS_PROTOCOL_VERSION,
        namespace: "system",
        type: "error",
        timestamp: Date.now(),
        payload: {
          code: "INTERNAL_ERROR",
          message: error instanceof Error ? error.message : "Unknown error",
        },
      });
    }
  }

  webSocketClose(connection: WebSocket) {
    this.connections.delete(connection);
    this.cleanupConnection(connection);
  }

  webSocketError(connection: WebSocket, error: unknown) {
    console.error("[DO] WebSocket error:", error);
    this.connections.delete(connection);
    this.cleanupConnection(connection);
  }

  /**
   * Clean up connection-related caches.
   */
  private async cleanupConnection(connection: WebSocket) {
    // Find the conversation this connection belongs to.
    for (const [conversationId, connections] of this.conversationConnections.entries()) {
      if (connections.has(connection)) {
        connections.delete(connection);

        // If no active connections remain, clean up mapping.
        if (connections.size === 0) {
          this.conversationConnections.delete(conversationId);
          console.log(`[DO] No more connections for conversation: ${conversationId}`);
        }

        break;
      }
    }

    // If all connections are closed, clear cached storage.
    if (this.connections.size === 0) {
      console.log('[DO] All connections closed, clearing storage');
      await this.conversationCache.clear();
    }
  }

  /**
   * Handle client messages.
   */
  private async handleMessage(connection: WebSocket, message: ClientMessage) {
    switch (message.namespace) {
      case "system":
        await this.handleSystemMessage(connection, message);
        break;
      case "chat":
        await this.handleChatMessage(connection, message as ChatClientMessage);
        break;
      default:
        this.sendToConnection(connection, {
          version: WS_PROTOCOL_VERSION,
          namespace: "system",
          type: "error",
          timestamp: Date.now(),
          payload: {
            code: "INVALID_MESSAGE",
            message: `Unsupported namespace: ${(message as ClientMessage).namespace}`,
          },
        });
    }
  }

  /**
   * Handle system messages.
   */
  private async handleSystemMessage(connection: WebSocket, message: ClientMessage) {
    if (message.type === "ping") {
      this.sendToConnection(connection, {
        version: WS_PROTOCOL_VERSION,
        namespace: "system",
        type: "pong",
        timestamp: Date.now(),
        payload: {},
      });
    }
  }

  /**
   * Handle chat messages.
   */
  private async handleChatMessage(connection: WebSocket, message: ChatClientMessage) {
    if (message.type === "join") {
      await this.handleJoinConversation(connection, message.payload.conversationId);
    } else if (message.type === "send") {
      await this.handleUserMessage(
        message.payload.conversationId,
        message.payload.content,
        message.id
      );
    }
  }

  /**
   * Handle join conversation requests.
   */
  private async handleJoinConversation(connection: WebSocket, conversationId: string) {
    try {
      console.log(`[DO] User joining conversation: ${conversationId}`);

      // Track connection-to-conversation mapping.
      if (!this.conversationConnections.has(conversationId)) {
        this.conversationConnections.set(conversationId, new Set());
      }
      this.conversationConnections.get(conversationId)!.add(connection);

      // Check whether this conversation is already loaded.
      let dbId = this.conversationDbIds.get(conversationId);

      if (!dbId) {
        // Load conversation info from the database.
        const db = getDBFromEnv({ DB: this.env.DB });
        // Note: historically conversationId might equal durableObjectId. In newer flows,
        // conversationId should be the DB primary key (conv_xxx). For compatibility we:
        // - try querying by ID directly
        // - fall back to durableObjectId
        
        // Try querying by ID directly.
        let [conversation] = await db
          .select()
          .from(agentConversationTable)
          .where(eq(agentConversationTable.id, conversationId));

        if (!conversation) {
           // Try querying by durableObjectId (compat for old data).
           [conversation] = await db
            .select()
            .from(agentConversationTable)
            .where(eq(agentConversationTable.durableObjectId, conversationId));
        }

        if (conversation) {
          dbId = conversation.id;
          this.conversationDbIds.set(conversationId, dbId);
          // Cache reverse mapping for future lookups.
          this.conversationDbIds.set(conversation.durableObjectId, dbId);
        } else {
          // If this is a temporary ID (conv- timestamp), it's a normal new conversation flow.
          if (conversationId.startsWith('conv-') && /^conv-\d+$/.test(conversationId)) {
            console.log(`[DO] New conversation (temporary ID): ${conversationId}, waiting for first message`);
          } else {
            console.warn(`[DO] Conversation not found: ${conversationId}`);
          }
          // Do nothing for now; create the conversation when the first message is sent.
          return;
        }
      }

      // Load recent history into storage (for AI context).
      if (dbId) {
        await this.loadHistoryToStorage(dbId, conversationId);
      }
    } catch (error) {
      console.error("[DO] Error joining conversation:", error);
      this.sendToConnection(connection, {
        version: WS_PROTOCOL_VERSION,
        namespace: "system",
        type: "error",
        timestamp: Date.now(),
        payload: {
          code: "INTERNAL_ERROR",
          message: "Failed to join conversation",
        },
      });
    }
  }

  /**
   * Handle a user message and call the OpenAI-compatible API.
   */
  private async handleUserMessage(
    conversationId: string,
    content: string,
    messageId?: string
  ) {
    const userMessageId = messageId || `user-${Date.now()}`;

    try {
      // Broadcast the user message.
      const userMessage: UIMessage = {
        id: userMessageId,
        role: "user" as const,
        parts: [{ type: "text", text: content }],
      };

      this.broadcastMessage({
        version: WS_PROTOCOL_VERSION,
        namespace: "chat",
        type: "message" as const,
        timestamp: Date.now(),
        payload: {
          conversationId,
          message: userMessage,
        },
      });

      // Resolve DB conversation ID.
      let dbId = this.conversationDbIds.get(conversationId);

      // If not cached, try to load or create it.
      if (!dbId) {
         const db = getDBFromEnv({ DB: this.env.DB });

         // Try querying by ID directly.
         let [conversation] = await db
          .select()
          .from(agentConversationTable)
          .where(eq(agentConversationTable.id, conversationId));

         if (!conversation) {
           // Try querying by durableObjectId (compat for old data).
           [conversation] = await db
            .select()
            .from(agentConversationTable)
            .where(eq(agentConversationTable.durableObjectId, conversationId));
         }

         // If still missing and this is a temporary ID, auto-create the conversation.
         if (!conversation && conversationId.startsWith('conv-') && /^conv-\d+$/.test(conversationId)) {
           console.log(`[DO] Auto-creating conversation for temporary ID: ${conversationId}`);
           // Use the temporary ID as durableObjectId.
           [conversation] = await db
             .insert(agentConversationTable)
             .values({
               userId: this.userId,
               title: "New Conversation",
               durableObjectId: conversationId,
             })
             .returning();
           console.log(`[DO] Created conversation with DB ID: ${conversation.id}`);
         }

         if (conversation) {
           dbId = conversation.id;
           this.conversationDbIds.set(conversationId, dbId);
           // Cache reverse mapping as well.
           this.conversationDbIds.set(conversation.durableObjectId, dbId);
         }
      }

      // Persist the user message to the database.
      if (dbId) {
        try {
          const db = getDBFromEnv({ DB: this.env.DB });
          await db.insert(agentMessageTable).values({
            conversationId: dbId,
            role: "user",
            content,
            parts: userMessage.parts,
          });

          // Update storage cache.
          await this.conversationCache.append(conversationId, { role: "user", content });
        } catch (error) {
          console.error("[DO] Failed to save user message:", error);
        }
      } else {
        console.error(`[DO] Cannot save message: conversationDbId not found for ${conversationId}`);
      }

      // Call the OpenAI-compatible API.
      await this.streamAIResponse(conversationId, content, crypto.randomUUID(), dbId);
    } catch (error) {
      console.error("[DO] Error handling user message:", error);
      this.broadcastMessage({
        version: WS_PROTOCOL_VERSION,
        namespace: "chat",
        type: "error",
        timestamp: Date.now(),
        payload: {
          conversationId,
          messageId: userMessageId,
          code: "AI_ERROR",
          message: error instanceof Error ? error.message : "Failed to process message",
        },
      });
    }
  }

  /**
   * Stream an AI response (OpenAI-compatible API).
   */
  private async streamAIResponse(conversationId: string, userMessage: string, messageId: string, dbId?: string) {
    // Notify generation start.
    this.broadcastMessage({
      version: WS_PROTOCOL_VERSION,
      namespace: "chat",
      type: "start",
      timestamp: Date.now(),
      payload: {
        conversationId,
        messageId,
      },
    });

    try {
      const env = this.env as Env;

      // Read config from env.
      const apiKey = env.OPENAI_API_KEY;
      const baseURL = env.OPENAI_API_BASE_URL || "https://api.openai.com/v1";
      const model = env.OPENAI_MODEL || "gpt-3.5-turbo";

      if (!apiKey) {
        throw new Error("API key is missing. Please set OPENAI_API_KEY");
      }

      // Fetch recent history.
      const history = await this.conversationCache.get(conversationId) || [];
      console.log(`[DO] Using ${history.length} history messages for AI call`);

      // Build the full message list (history + current user message).
      const messages = [
        ...history,
        { role: "user", content: userMessage }
      ];

      // Call the OpenAI-compatible API.
      const response = await fetch(`${baseURL}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages,
          stream: true,
        }),
      });

      if (!response.ok) {
        throw new Error(`API error: ${response.status} ${response.statusText}`);
      }

      // Handle streaming response.
      const reader = response.body?.getReader();
      const decoder = new TextDecoder();
      let fullText = "";

      if (!reader) {
        throw new Error("Response body is not readable");
      }

      try {
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();

          if (done) {
            break;
          }

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";

          for (const line of lines) {
            const trimmedLine = line.trim();

            if (!trimmedLine || trimmedLine === "data: [DONE]") {
              continue;
            }

            if (trimmedLine.startsWith("data: ")) {
              try {
                const jsonData = JSON.parse(trimmedLine.slice(6));
                const delta = jsonData.choices[0]?.delta?.content;

                if (delta) {
                  fullText += delta;
                  this.broadcastMessage({
                    version: WS_PROTOCOL_VERSION,
                    namespace: "chat",
                    type: "token",
                    timestamp: Date.now(),
                    payload: {
                      conversationId,
                      messageId,
                      token: delta,
                    },
                  });
                }
              } catch (error) {
                console.error("[DO] Failed to parse SSE data:", error);
              }
            }
          }
        }
      } finally {
        reader.releaseLock();
      }

      // Trim leading/trailing whitespace/newlines.
      fullText = fullText.trim();

      // Notify completion.
      const aiMessage: UIMessage = {
        id: messageId,
        role: "assistant" as const,
        parts: [{ type: "text", text: fullText }],
      };

      this.broadcastMessage({
        version: WS_PROTOCOL_VERSION,
        namespace: "chat",
        type: "end" as const,
        timestamp: Date.now(),
        payload: {
          conversationId,
          message: aiMessage,
        },
      });

      // Persist the assistant message to the database.
      if (dbId) {
        try {
          const db = getDBFromEnv({ DB: this.env.DB });
          await db.insert(agentMessageTable).values({
            conversationId: dbId,
            role: "assistant",
            content: fullText,
            parts: aiMessage.parts,
          });

          // Update conversation updatedAt.
          await db
            .update(agentConversationTable)
            .set({ updatedAt: new Date() })
            .where(eq(agentConversationTable.id, dbId));

          // Update storage cache.
          await this.conversationCache.append(conversationId, { role: "assistant", content: fullText });
        } catch (error) {
          console.error("[DO] Failed to save AI message:", error);
        }
      }
    } catch (error) {
      console.error("[DO] AI stream error:", error);
      this.broadcastMessage({
        version: WS_PROTOCOL_VERSION,
        namespace: "chat",
        type: "error",
        timestamp: Date.now(),
        payload: {
          conversationId,
          messageId,
          code: "AI_ERROR",
          message: error instanceof Error ? error.message : "AI request failed",
        },
      });
    }
  }  /**
   * Broadcast a message to all clients.
   */
  private broadcastMessage(message: ServerMessage) {
    const payload = JSON.stringify(message);
    for (const connection of this.connections) {
      try {
        connection.send(payload);
      } catch (error) {
        console.error("[DO] Failed to broadcast:", error);
        this.connections.delete(connection);
      }
    }
  }

  /**
   * Send a message to a specific connection.
   */
  private sendToConnection(connection: WebSocket, message: ServerMessage) {
    try {
      connection.send(JSON.stringify(message));
    } catch (error) {
      console.error("[DO] Failed to send to connection:", error);
    }
  }

  private sendInvalidMessage(connection: WebSocket, message: string) {
    this.sendToConnection(connection, {
      version: WS_PROTOCOL_VERSION,
      namespace: "system",
      type: "error",
      timestamp: Date.now(),
      payload: {
        code: "INVALID_MESSAGE",
        message,
      },
    });
  }

  /**
   * Load recent history into storage cache.
   * Note: the frontend already paginates history via HTTP API; this is only for AI context.
   * For performance, only the most recent 100 messages are loaded.
   */
  private async loadHistoryToStorage(conversationDbId: string, conversationId: string) {
    try {
      console.log(`[DO] Loading history for conversation DB ID: ${conversationDbId}`);
      const db = getDBFromEnv({ DB: this.env.DB });

      // Only load the most recent 100 messages as AI context to avoid performance issues.
      const messages = await db
        .select()
        .from(agentMessageTable)
        .where(eq(agentMessageTable.conversationId, conversationDbId))
        .orderBy(desc(agentMessageTable.createdAt))
        .limit(100);

      // Reverse so messages are in chronological order.
      messages.reverse();

      console.log(`[DO] Found ${messages.length} history messages (limited to 100 for AI context)`);

      // Build the history cache (used for AI API calls only).
      const history: Array<{ role: string; content: string }> = [];

      for (const msg of messages) {
        history.push({
          role: msg.role,
          content: msg.content,
        });
      }

      // Save into cache (loaded from D1).
      await this.conversationCache.set(conversationId, history);
      console.log(`[DO] Loaded and cached ${history.length} messages for conversation ${conversationId}`);

      // We do not send history messages to the frontend; it loads them via HTTP API.
    } catch (error) {
      console.error("[DO] Error loading history:", error);
    }
  }
}
