import { useCallback, useEffect, useRef, useState } from "react";
import type { ServerMessage, UIMessage, WS_PROTOCOL_VERSION } from "../types/websocket-message";

async function readErrorMessageFromResponse(res: Response): Promise<string> {
  try {
    const text = await res.text();
    const data = JSON.parse(text) as unknown;
    if (typeof data === "object" && data && "error" in data && typeof (data as any).error === "string") {
      return String((data as any).error);
    }
    return text || `Request failed (${res.status})`;
  } catch {
    return `Request failed (${res.status})`;
  }
}

function errorCodeFromStatus(status: number | null | undefined) {
  if (status === 401) return "UNAUTHORIZED" as const;
  if (status === 404) return "NOT_FOUND" as const;
  if (status === 429) return "RATE_LIMIT" as const;
  return "INTERNAL_ERROR" as const;
}

class WebSocketManager {
  private static instance: WebSocketManager | null = null;
  private ws: WebSocket | null = null;
  private isConnecting = false;
  private reconnectTimer: number | null = null;
  private abortController: AbortController | null = null;

  private subscribers = new Map<string, Set<(message: ServerMessage) => void>>();
  private connectionListeners = new Set<(connected: boolean) => void>();
  private currentConversationId: string | null = null;

  static getInstance() {
    if (!WebSocketManager.instance) WebSocketManager.instance = new WebSocketManager();
    return WebSocketManager.instance;
  }

  subscribe(hookId: string, callback: (message: ServerMessage) => void) {
    if (!this.subscribers.has(hookId)) this.subscribers.set(hookId, new Set());
    this.subscribers.get(hookId)!.add(callback);
  }

  unsubscribe(hookId: string, callback: (message: ServerMessage) => void) {
    const set = this.subscribers.get(hookId);
    if (!set) return;
    set.delete(callback);
    if (set.size === 0) this.subscribers.delete(hookId);
  }

  subscribeConnection(callback: (connected: boolean) => void) {
    this.connectionListeners.add(callback);
    callback(this.isConnected());
  }

  unsubscribeConnection(callback: (connected: boolean) => void) {
    this.connectionListeners.delete(callback);
  }

  getSubscriberCount() {
    return this.subscribers.size;
  }

  isConnected() {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  private broadcast(message: ServerMessage) {
    for (const callbacks of this.subscribers.values()) {
      for (const cb of callbacks) {
        try {
          cb(message);
        } catch (e) {
          console.error("[WSManager] subscriber callback error:", e);
        }
      }
    }
  }

  private notifyConnectionChange(connected: boolean) {
    for (const cb of this.connectionListeners) {
      try {
        cb(connected);
      } catch (e) {
        console.error("[WSManager] connection callback error:", e);
      }
    }
  }

  async connect() {
    if (this.isConnected()) return;
    if (this.isConnecting) return;

    if (this.abortController) this.abortController.abort();
    const controller = new AbortController();
    this.abortController = controller;
    this.isConnecting = true;

    try {
      const sessionRes = await fetch("/api/agent/ws/session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (!sessionRes.ok) {
        const message = await readErrorMessageFromResponse(sessionRes);
        const error = new Error(message) as Error & { status?: number };
        error.status = sessionRes.status;
        throw error;
      }
      const { sessionId } = (await sessionRes.json()) as { sessionId: string };
      if (controller.signal.aborted) return;

      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const wsUrl = `${protocol}//${window.location.host}/api/agent/ws/connect?sessionId=${encodeURIComponent(sessionId)}`;
      const ws = new WebSocket(wsUrl);

      ws.onopen = () => {
        if (controller.signal.aborted) {
          ws.close();
          return;
        }
        this.isConnecting = false;
        this.notifyConnectionChange(true);
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data) as ServerMessage;
          this.broadcast(msg);
        } catch (e) {
          console.error("[WSManager] failed to parse message:", e);
        }
      };

      ws.onerror = () => {
        this.isConnecting = false;
      };

      ws.onclose = () => {
        if (this.ws === ws) {
          this.ws = null;
          this.isConnecting = false;
          this.currentConversationId = null;
          this.notifyConnectionChange(false);

          if (this.subscribers.size > 0) {
            this.reconnectTimer = window.setTimeout(() => {
              this.reconnectTimer = null;
              this.connect();
            }, 3000);
          }
        }
      };

      this.ws = ws;
    } catch (e) {
      if (e instanceof Error && e.name !== "AbortError") {
        console.error("[WSManager] connect failed:", e);
        const status = "status" in e && typeof (e as any).status === "number" ? Number((e as any).status) : undefined;
        this.broadcast({
          version: "1.0" as typeof WS_PROTOCOL_VERSION,
          namespace: "system",
          type: "error",
          timestamp: Date.now(),
          payload: {
            code: errorCodeFromStatus(status),
            message: e.message || "Failed to connect",
            details: status ? { status } : undefined,
          },
        } satisfies ServerMessage);
      }
      this.isConnecting = false;
    } finally {
      if (this.abortController === controller) this.abortController = null;
    }
  }

  disconnect() {
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
    if (this.reconnectTimer) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.isConnecting = false;
    this.currentConversationId = null;
    this.notifyConnectionChange(false);
  }

  joinConversation(conversationId: string) {
    if (!this.isConnected()) return;
    if (this.currentConversationId === conversationId) return;

    const msg = {
      version: "1.0" as typeof WS_PROTOCOL_VERSION,
      namespace: "chat" as const,
      type: "join",
      timestamp: Date.now(),
      payload: { conversationId },
    };
    this.ws?.send(JSON.stringify(msg));
    this.currentConversationId = conversationId;
  }

  sendMessage(conversationId: string, content: string) {
    if (!this.isConnected()) throw new Error("WebSocket is not connected");
    const msg = {
      version: "1.0" as typeof WS_PROTOCOL_VERSION,
      namespace: "chat" as const,
      type: "send",
      timestamp: Date.now(),
      payload: { conversationId, content },
    };
    this.ws?.send(JSON.stringify(msg));
  }
}

type Options = {
  conversationId: string;
  autoConnect?: boolean;
};

type Return = {
  messages: UIMessage[];
  isConnected: boolean;
  isLoading: boolean;
  isLoadingMore: boolean;
  hasMore: boolean;
  error: Error | null;
  sendMessage: (content: string) => void;
  loadMore: () => void;
  clearMessages: () => void;
};

export function useAIChatDO(options: Options): Return {
  const { conversationId, autoConnect = true } = options;

  const [messages, setMessages] = useState<UIMessage[]>([]);
  const [isConnected, setIsConnected] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const [currentToken, setCurrentToken] = useState("");
  const [currentMessageId, setCurrentMessageId] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);

  const hookIdRef = useRef(`hook-${Math.random().toString(36).slice(2, 10)}`);
  const managerRef = useRef<WebSocketManager>(WebSocketManager.getInstance());
  const conversationIdRef = useRef(conversationId);

  useEffect(() => {
    conversationIdRef.current = conversationId;
  }, [conversationId]);

  const loadHistoryFromHTTP = useCallback(async (convId: string, page = 1, append = false) => {
    if (!convId || convId.startsWith("conv-")) {
      setMessages([]);
      setHasMore(false);
      setCurrentPage(1);
      return;
    }

    setIsLoadingMore(true);
    try {
      const res = await fetch(`/api/agent/conversations/${encodeURIComponent(convId)}?page=${page}&pageSize=20`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error(`Failed to load history (${res.status})`);
      const data = (await res.json()) as {
        messages: Array<{ id: string; role: "user" | "assistant" | "system"; parts: any }>;
        pagination: { hasMore: boolean; page: number };
      };

      const uiMessages: UIMessage[] = data.messages.map((m) => ({
        id: m.id,
        role: m.role,
        parts: (m.parts as any) as Array<{ type: "text"; text: string }>,
      }));

      if (append) {
        setMessages((prev) => [...uiMessages, ...prev]);
      } else {
        setMessages(uiMessages);
      }
      setHasMore(Boolean(data.pagination?.hasMore));
      setCurrentPage(page);
    } catch (e) {
      setError(e instanceof Error ? e : new Error("Failed to load history"));
    } finally {
      setIsLoadingMore(false);
    }
  }, []);

  const handleServerMessage = useCallback((message: ServerMessage) => {
    if (message.namespace === "chat" && typeof (message.payload as any)?.conversationId === "string") {
      if ((message.payload as any).conversationId !== conversationIdRef.current) return;
    }

    if (message.namespace === "system") {
      if (message.type === "error") setError(new Error((message.payload as any).message ?? "Error"));
      return;
    }

    if (message.namespace !== "chat") return;

    if (message.type === "history") {
      return;
    }

    if (message.type === "message") {
      setMessages((prev) => [...prev, (message.payload as any).message as UIMessage]);
      return;
    }

    if (message.type === "start") {
      setIsLoading(true);
      setCurrentMessageId((message.payload as any).messageId ?? null);
      setCurrentToken("");
      return;
    }

    if (message.type === "token") {
      setCurrentToken((prev) => prev + String((message.payload as any).token ?? ""));
      return;
    }

    if (message.type === "end") {
      setMessages((prev) => [...prev, (message.payload as any).message as UIMessage]);
      setIsLoading(false);
      setCurrentToken("");
      setCurrentMessageId(null);
      return;
    }

    if (message.type === "error") {
      setError(new Error((message.payload as any).message ?? "AI error"));
      setIsLoading(false);
      return;
    }
  }, []);

  useEffect(() => {
    setCurrentToken("");
    setCurrentMessageId(null);
    setError(null);
    setMessages([]);
    setHasMore(false);
    setCurrentPage(1);

    loadHistoryFromHTTP(conversationId);

    if (managerRef.current.isConnected()) {
      managerRef.current.joinConversation(conversationId);
    }
  }, [conversationId, loadHistoryFromHTTP]);

  const connect = useCallback(async () => {
    const manager = managerRef.current;
    await manager.connect();
    manager.joinConversation(conversationIdRef.current);
  }, []);

  useEffect(() => {
    const manager = managerRef.current;
    const hookId = hookIdRef.current;

    manager.subscribe(hookId, handleServerMessage);
    const connectionListener = (connected: boolean) => {
      setIsConnected(connected);
      if (connected) setError(null);
      if (connected) manager.joinConversation(conversationIdRef.current);
    };
    manager.subscribeConnection(connectionListener);

    if (autoConnect) connect();

    return () => {
      manager.unsubscribe(hookId, handleServerMessage);
      manager.unsubscribeConnection(connectionListener);
      if (manager.getSubscriberCount() === 0) manager.disconnect();
    };
  }, [autoConnect, connect, handleServerMessage]);

  const sendMessage = useCallback((content: string) => {
    if (!content.trim()) return;
    try {
      managerRef.current.sendMessage(conversationIdRef.current, content);
    } catch (e) {
      setError(e instanceof Error ? e : new Error("Send failed"));
    }
  }, []);

  const loadMore = useCallback(() => {
    if (isLoadingMore || !hasMore) return;
    loadHistoryFromHTTP(conversationIdRef.current, currentPage + 1, true);
  }, [currentPage, hasMore, isLoadingMore, loadHistoryFromHTTP]);

  const clearMessages = useCallback(() => {
    setMessages([]);
    setCurrentToken("");
    setCurrentPage(1);
    setHasMore(false);
  }, []);

  const displayMessages =
    currentToken && currentMessageId
      ? [
          ...messages,
          { id: currentMessageId, role: "assistant" as const, parts: [{ type: "text" as const, text: currentToken }] } as UIMessage,
        ]
      : messages;

  return { messages: displayMessages, isConnected, isLoading, isLoadingMore, hasMore, error, sendMessage, loadMore, clearMessages };
}
