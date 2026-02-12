// 这个模块在 Node 运行时构造统一 Env，给 SSR 页面和中间件复用。
import Redis from "ioredis";
import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
  type GetObjectCommandOutput
} from "@aws-sdk/client-s3";
import { Readable } from "node:stream";

import type { Env, KVListResult, KVNamespace, R2Bucket, R2ListResult, R2Object, R2PutOptions } from "../env";

class RedisKvNamespace implements KVNamespace {
  constructor(private readonly redis: Redis) {}

  async get(key: string) {
    return await this.redis.get(key);
  }

  async put(key: string, value: string, options?: { expirationTtl?: number }) {
    if (options?.expirationTtl && options.expirationTtl > 0) {
      await this.redis.set(key, value, "EX", options.expirationTtl);
      return;
    }
    await this.redis.set(key, value);
  }

  async delete(key: string) {
    await this.redis.del(key);
  }

  async list(options?: { prefix?: string; limit?: number; cursor?: string }): Promise<KVListResult> {
    const cursor = options?.cursor ?? "0";
    const prefix = options?.prefix ?? "";
    const limit = Math.max(1, Math.min(options?.limit ?? 1000, 5000));
    const [nextCursor, keys] = await this.redis.scan(cursor, "MATCH", `${prefix}*`, "COUNT", limit);
    const nowSeconds = Math.floor(Date.now() / 1000);
    const pipeline = this.redis.pipeline();
    for (const key of keys) pipeline.ttl(key);
    const ttlRows = await pipeline.exec();

    return {
      keys: keys.map((name, index) => {
        const ttl = typeof ttlRows?.[index]?.[1] === "number" ? Number(ttlRows?.[index]?.[1]) : -1;
        return {
          name,
          expiration: ttl > 0 ? nowSeconds + ttl : undefined
        };
      }),
      list_complete: nextCursor === "0",
      cursor: nextCursor
    };
  }
}

function normalizeBody(
  value: string | ArrayBuffer | Uint8Array | Buffer | ReadableStream<Uint8Array>
): PutObjectCommand["input"]["Body"] {
  if (typeof value === "string") return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (value instanceof Uint8Array) return value;
  if (value instanceof Buffer) return value;
  return Readable.fromWeb(value);
}

function toWebStream(body: GetObjectCommandOutput["Body"]): ReadableStream<Uint8Array> | null {
  if (!body) return null;
  if (typeof body === "object" && "transformToWebStream" in body && typeof body.transformToWebStream === "function") {
    return body.transformToWebStream();
  }
  if (body instanceof Readable) {
    return Readable.toWeb(body) as ReadableStream<Uint8Array>;
  }
  return null;
}

class S3Object implements R2Object {
  public readonly body: ReadableStream<Uint8Array> | null;
  public readonly httpEtag?: string;
  public readonly uploaded?: Date;
  public readonly size?: number;

  constructor(private readonly output: GetObjectCommandOutput) {
    this.body = toWebStream(output.Body);
    this.httpEtag = output.ETag ? output.ETag.replaceAll("\"", "") : undefined;
    this.uploaded = output.LastModified;
    this.size = output.ContentLength;
  }

  writeHttpMetadata(headers: Headers) {
    if (this.output.ContentType) headers.set("content-type", this.output.ContentType);
    if (this.output.CacheControl) headers.set("cache-control", this.output.CacheControl);
    if (this.output.ContentDisposition) headers.set("content-disposition", this.output.ContentDisposition);
    if (this.output.ContentEncoding) headers.set("content-encoding", this.output.ContentEncoding);
    if (this.output.ContentLanguage) headers.set("content-language", this.output.ContentLanguage);
  }

  async text() {
    if (!this.output.Body) return "";
    if (typeof this.output.Body === "object" && "transformToString" in this.output.Body) {
      return await this.output.Body.transformToString();
    }
    const web = toWebStream(this.output.Body);
    if (!web) return "";
    const reader = web.getReader();
    const decoder = new TextDecoder();
    let result = "";
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      result += decoder.decode(chunk.value, { stream: true });
    }
    result += decoder.decode();
    return result;
  }
}

class S3Bucket implements R2Bucket {
  constructor(
    private readonly client: S3Client,
    private readonly bucket: string
  ) {}

  async get(key: string) {
    const output = await this.client
      .send(new GetObjectCommand({ Bucket: this.bucket, Key: key }))
      .catch((error: unknown) => {
        if (typeof error === "object" && error && "name" in error && error.name === "NoSuchKey") {
          return null;
        }
        throw error;
      });
    if (!output) return null;
    return new S3Object(output);
  }

  async put(
    key: string,
    value: string | ArrayBuffer | Uint8Array | Buffer | ReadableStream<Uint8Array>,
    options?: R2PutOptions
  ) {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: normalizeBody(value),
        ContentType: options?.httpMetadata?.contentType,
        CacheControl: options?.httpMetadata?.cacheControl,
        ContentDisposition: options?.httpMetadata?.contentDisposition,
        ContentEncoding: options?.httpMetadata?.contentEncoding,
        ContentLanguage: options?.httpMetadata?.contentLanguage,
        Metadata: options?.customMetadata
      })
    );
  }

  async delete(key: string | string[]) {
    if (Array.isArray(key)) {
      if (!key.length) return;
      await this.client.send(
        new DeleteObjectsCommand({
          Bucket: this.bucket,
          Delete: { Objects: key.map((item) => ({ Key: item })), Quiet: true }
        })
      );
      return;
    }
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }

  async list(options?: { prefix?: string; limit?: number; cursor?: string }): Promise<R2ListResult> {
    const output = await this.client.send(
      new ListObjectsV2Command({
        Bucket: this.bucket,
        Prefix: options?.prefix,
        ContinuationToken: options?.cursor || undefined,
        MaxKeys: Math.max(1, Math.min(options?.limit ?? 1000, 1000))
      })
    );
    return {
      objects: (output.Contents ?? []).map((item) => ({
        key: item.Key ?? "",
        size: item.Size,
        uploaded: item.LastModified,
        httpEtag: item.ETag ? item.ETag.replaceAll("\"", "") : undefined,
        httpMetadata: {}
      })),
      truncated: Boolean(output.IsTruncated),
      cursor: output.NextContinuationToken
    };
  }
}

let cachedEnv: Env | null = null;

export function getEnvFromAstroLocals(_locals: unknown): Env {
  if (cachedEnv) return cachedEnv;

  const redisUrl = process.env.REDIS_URL ?? "";
  const databaseUrl = process.env.DATABASE_URL ?? "";

  const redis = redisUrl ? new Redis(redisUrl) : null;
  const kv = redis ? new RedisKvNamespace(redis) : undefined;

  const s3Endpoint = process.env.S3_ENDPOINT;
  const s3AccessKeyId = process.env.S3_ACCESS_KEY_ID;
  const s3SecretAccessKey = process.env.S3_SECRET_ACCESS_KEY;
  const s3Bucket = process.env.S3_BUCKET;
  const s3Region = process.env.S3_REGION ?? "us-east-1";
  const s3ForcePathStyle = String(process.env.S3_FORCE_PATH_STYLE ?? "false") === "true";

  let blogStorage: R2Bucket | undefined;
  if (s3Endpoint && s3AccessKeyId && s3SecretAccessKey && s3Bucket) {
    const client = new S3Client({
      region: s3Region,
      endpoint: s3Endpoint,
      forcePathStyle: s3ForcePathStyle,
      credentials: {
        accessKeyId: s3AccessKeyId,
        secretAccessKey: s3SecretAccessKey
      }
    });
    blogStorage = new S3Bucket(client, s3Bucket);
  }

  cachedEnv = {
    APP_ENV: process.env.APP_ENV,
    NODE_ENV: process.env.NODE_ENV,
    KV: kv,
    DB: databaseUrl || undefined,
    BLOG_STORAGE: blogStorage,
    AGENT_CONVERSATION_WS: {},
    OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    OPENAI_API_BASE_URL: process.env.OPENAI_API_BASE_URL,
    OPENAI_MODEL: process.env.OPENAI_MODEL,
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
    STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY,
    STRIPE_WEBHOOK_SECRET: process.env.STRIPE_WEBHOOK_SECRET,
    STRIPE_PUBLISHABLE_KEY: process.env.STRIPE_PUBLISHABLE_KEY,
    TURNSTILE_SECRET_KEY: process.env.TURNSTILE_SECRET_KEY,
    TURNSTILE_SITE_KEY: process.env.TURNSTILE_SITE_KEY,
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY,
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    EMAIL_FROM: process.env.EMAIL_FROM,
    SITE_URL: process.env.SITE_URL,
    DEV_ADMIN_TOKEN: process.env.DEV_ADMIN_TOKEN
  };

  return cachedEnv;
}
