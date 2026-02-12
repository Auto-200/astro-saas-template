/**
 * WebSocket message type definitions.
 * Based on a gateway project implementation, with a multi-namespace message system.
 */

/**
 * WebSocket protocol version
 */
export const WS_PROTOCOL_VERSION = "1.0" as const;

/**
 * Namespace
 */
export type Namespace = "system" | "chat" | "container" | "file";

/**
 * Base message shape
 */
export interface BaseMessage {
  version: typeof WS_PROTOCOL_VERSION;
  namespace: Namespace;
  type: string;
  id?: string;
  timestamp: number;
  payload: unknown;
}

/**
 * UI Message (simplified; does not depend on an AI SDK)
 */
export interface UIMessage {
  id: string;
  role: "user" | "assistant" | "system";
  parts: Array<{
    type: "text";
    text: string;
  }>;
}

// ============================================
// System namespace
// ============================================

export type SystemClientMessage =
  | {
      version: typeof WS_PROTOCOL_VERSION;
      namespace: "system";
      type: "hello";
      timestamp: number;
      payload: {
        clientVersion: string;
        capabilities: string[];
      };
    }
  | {
      version: typeof WS_PROTOCOL_VERSION;
      namespace: "system";
      type: "ping";
      timestamp: number;
      payload: Record<string, never>;
    };

export type SystemServerMessage =
  | {
      version: typeof WS_PROTOCOL_VERSION;
      namespace: "system";
      type: "welcome";
      timestamp: number;
      payload: {
        serverVersion: string;
        conversationId: string;
        capabilities: string[];
      };
    }
  | {
      version: typeof WS_PROTOCOL_VERSION;
      namespace: "system";
      type: "pong";
      timestamp: number;
      payload: Record<string, never>;
    }
  | {
      version: typeof WS_PROTOCOL_VERSION;
      namespace: "system";
      type: "error";
      id?: string;
      timestamp: number;
      payload: {
        code: "UNAUTHORIZED" | "NOT_FOUND" | "INTERNAL_ERROR" | "RATE_LIMIT" | "INVALID_MESSAGE" | "UNSUPPORTED_VERSION";
        message: string;
        details?: Record<string, unknown>;
      };
    };

// ============================================
// Chat namespace
// ============================================

export type ChatClientMessage =
  | {
      version: typeof WS_PROTOCOL_VERSION;
      namespace: "chat";
      type: "join";
      id?: string;
      timestamp: number;
      payload: {
        conversationId: string;
      };
    }
  | {
      version: typeof WS_PROTOCOL_VERSION;
      namespace: "chat";
      type: "send";
      id?: string;
      timestamp: number;
      payload: {
        conversationId: string;
        content: string;
      };
    }
  | {
      version: typeof WS_PROTOCOL_VERSION;
      namespace: "chat";
      type: "cancel";
      id?: string;
      timestamp: number;
      payload: {
        conversationId: string;
        messageId: string;
      };
    }
  | {
      version: typeof WS_PROTOCOL_VERSION;
      namespace: "chat";
      type: "regenerate";
      id?: string;
      timestamp: number;
      payload: {
        conversationId: string;
        messageId: string;
      };
    };

export type ChatServerMessage =
  | {
      version: typeof WS_PROTOCOL_VERSION;
      namespace: "chat";
      type: "history";
      id?: string;
      timestamp: number;
      payload: {
        conversationId: string;
        messages: UIMessage[];
      };
    }
  | {
      version: typeof WS_PROTOCOL_VERSION;
      namespace: "chat";
      type: "message";
      id?: string;
      timestamp: number;
      payload: {
        conversationId: string;
        message: UIMessage;
      };
    }
  | {
      version: typeof WS_PROTOCOL_VERSION;
      namespace: "chat";
      type: "start";
      id?: string;
      timestamp: number;
      payload: {
        conversationId: string;
        messageId: string;
      };
    }
  | {
      version: typeof WS_PROTOCOL_VERSION;
      namespace: "chat";
      type: "token";
      id?: string;
      timestamp: number;
      payload: {
        conversationId: string;
        messageId: string;
        token: string;
      };
    }
  | {
      version: typeof WS_PROTOCOL_VERSION;
      namespace: "chat";
      type: "end";
      id?: string;
      timestamp: number;
      payload: {
        conversationId: string;
        message: UIMessage;
        usage?: {
          promptTokens: number;
          completionTokens: number;
          totalTokens: number;
        };
      };
    }
  | {
      version: typeof WS_PROTOCOL_VERSION;
      namespace: "chat";
      type: "error";
      id?: string;
      timestamp: number;
      payload: {
        conversationId: string;
        messageId?: string;
        code: "AI_ERROR" | "RATE_LIMIT" | "CONTEXT_TOO_LONG";
        message: string;
        details?: Record<string, unknown>;
      };
    };

// ============================================
// Container namespace (planned)
// ============================================

export type ContainerServerMessage =
  | {
      version: typeof WS_PROTOCOL_VERSION;
      namespace: "container";
      type: "status";
      timestamp: number;
      payload: {
        containerId: string;
        status: "running" | "stopped" | "error" | "starting" | "stopping";
        message?: string;
      };
    }
  | {
      version: typeof WS_PROTOCOL_VERSION;
      namespace: "container";
      type: "resource";
      timestamp: number;
      payload: {
        containerId: string;
        cpu: number;
        memory: number;
        disk: number;
      };
    };

// ============================================
// File namespace (planned)
// ============================================

export type FileServerMessage =
  | {
      version: typeof WS_PROTOCOL_VERSION;
      namespace: "file";
      type: "change";
      timestamp: number;
      payload: {
        path: string;
        action: "create" | "update" | "delete";
        content?: string;
      };
    }
  | {
      version: typeof WS_PROTOCOL_VERSION;
      namespace: "file";
      type: "batch";
      timestamp: number;
      payload: {
        changes: Array<{
          path: string;
          action: "create" | "update" | "delete";
        }>;
      };
    };

// ============================================
// Union types
// ============================================

export type ClientMessage = SystemClientMessage | ChatClientMessage;

export type ServerMessage =
  | SystemServerMessage
  | ChatServerMessage
  | ContainerServerMessage
  | FileServerMessage;

// ============================================
// Helpers
// ============================================

/**
 * Create a base message
 */
export function createMessage<T extends BaseMessage>(
  namespace: Namespace,
  type: string,
  payload: T["payload"],
  id?: string
): T {
  return {
    version: WS_PROTOCOL_VERSION,
    namespace,
    type,
    id,
    timestamp: Date.now(),
    payload,
  } as T;
}

/**
 * Validate message shape
 */
export function isValidMessage(data: unknown): data is BaseMessage {
  if (!data || typeof data !== "object") {
    return false;
  }

  const obj = data as Record<string, unknown>;
  return (
    obj.version === WS_PROTOCOL_VERSION &&
    typeof obj.namespace === "string" &&
    typeof obj.type === "string" &&
    typeof obj.timestamp === "number" &&
    "payload" in obj
  );
}
