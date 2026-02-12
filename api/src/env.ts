export type KVListKey = {
  name: string;
  expiration?: number;
};

export type KVListResult = {
  keys: KVListKey[];
  list_complete: boolean;
  cursor?: string;
};

export type KVNamespace = {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
  list(options?: { prefix?: string; limit?: number; cursor?: string }): Promise<KVListResult>;
};

export type D1ResultMeta = {
  changes: number;
  duration: number;
  last_row_id: number | null;
};

export type D1Result<T = Record<string, unknown>> = {
  success: boolean;
  meta: D1ResultMeta;
  results: T[];
};

export type D1PreparedStatement = {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(column?: string): Promise<T | null>;
  run<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
};

export type D1Database = {
  __pool?: unknown;
  prepare(sql: string): D1PreparedStatement;
};

export type R2Object = {
  body: ReadableStream<Uint8Array> | null;
  httpEtag?: string;
  uploaded?: Date;
  size?: number;
  writeHttpMetadata(headers: Headers): void;
  text(): Promise<string>;
};

export type R2PutOptions = {
  httpMetadata?: {
    contentType?: string;
    cacheControl?: string;
    contentDisposition?: string;
    contentEncoding?: string;
    contentLanguage?: string;
  };
  customMetadata?: Record<string, string | undefined>;
};

export type R2ListResult = {
  objects: Array<{
    key: string;
    size?: number;
    uploaded?: Date;
    httpEtag?: string;
    httpMetadata?: Record<string, string | undefined>;
  }>;
  truncated: boolean;
  cursor?: string;
};

export type R2Bucket = {
  get(key: string): Promise<R2Object | null>;
  put(
    key: string,
    value: string | ArrayBuffer | Uint8Array | Buffer | ReadableStream<Uint8Array>,
    options?: R2PutOptions
  ): Promise<void>;
  delete(key: string | string[]): Promise<void>;
  list(options?: { prefix?: string; limit?: number; cursor?: string }): Promise<R2ListResult>;
};

export type Env = {
  APP_ENV?: string;
  NODE_ENV?: string;

  KV?: KVNamespace;
  DB?: D1Database;
  BLOG_STORAGE?: R2Bucket;
  AGENT_CONVERSATION_WS?: Record<string, unknown>;

  OPENAI_API_KEY?: string;
  OPENAI_API_BASE_URL?: string;
  OPENAI_MODEL?: string;

  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;

  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  STRIPE_PUBLISHABLE_KEY?: string;

  TURNSTILE_SECRET_KEY?: string;
  TURNSTILE_SITE_KEY?: string;
  NEXT_PUBLIC_TURNSTILE_SITE_KEY?: string;

  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  SITE_URL?: string;

  // Split dev helpers
  WS_AUTH_TARGET?: string;

  // Dev-only helpers (must be disabled in production)
  DEV_ADMIN_TOKEN?: string;
};
