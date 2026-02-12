// 这个模块负责从环境变量组装运行期 Env，供 Hono 路由和 WS 处理共用。
import Redis from "ioredis";
import { Pool } from "pg";
import { S3Client } from "@aws-sdk/client-s3";

import type { Env } from "../env";
import { RedisKvNamespace } from "./kv";
import { PgD1Database } from "./pg-d1";
import { S3R2Bucket } from "./s3-r2";

type RuntimeServices = {
  env: Env;
  dbPool: Pool;
  redis: Redis;
  redisSubscriber: Redis;
};

let cached: RuntimeServices | null = null;

function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

export function getRuntimeServices() {
  if (cached) return cached;

  const databaseUrl = required("DATABASE_URL");
  const redisUrl = required("REDIS_URL");
  const s3Endpoint = process.env.S3_ENDPOINT;
  const s3AccessKeyId = process.env.S3_ACCESS_KEY_ID;
  const s3SecretAccessKey = process.env.S3_SECRET_ACCESS_KEY;
  const s3Bucket = process.env.S3_BUCKET;
  const s3Region = process.env.S3_REGION ?? "us-east-1";
  const s3ForcePathStyle = String(process.env.S3_FORCE_PATH_STYLE ?? "false") === "true";

  const dbPool = new Pool({ connectionString: databaseUrl });
  const redis = new Redis(redisUrl);
  const redisSubscriber = new Redis(redisUrl);
  const kv = new RedisKvNamespace(redis);
  const db = new PgD1Database(dbPool);

  let blogStorage: S3R2Bucket | undefined;
  if (s3Endpoint && s3AccessKeyId && s3SecretAccessKey && s3Bucket) {
    const s3Client = new S3Client({
      region: s3Region,
      endpoint: s3Endpoint,
      forcePathStyle: s3ForcePathStyle,
      credentials: {
        accessKeyId: s3AccessKeyId,
        secretAccessKey: s3SecretAccessKey
      }
    });
    blogStorage = new S3R2Bucket(s3Client, s3Bucket);
  }

  const env: Env = {
    APP_ENV: process.env.APP_ENV,
    NODE_ENV: process.env.NODE_ENV,
    KV: kv,
    DB: db,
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

  cached = { env, dbPool, redis, redisSubscriber };
  return cached;
}
