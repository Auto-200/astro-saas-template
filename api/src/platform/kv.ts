// 这个模块把 Redis 包装成 KV 风格接口，兼容原有 session/token/限流逻辑。
import Redis from "ioredis";

import type { KVListResult, KVNamespace } from "../env";

export class RedisKvNamespace implements KVNamespace {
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
    const pattern = `${prefix}*`;

    const [nextCursor, keys] = await this.redis.scan(cursor, "MATCH", pattern, "COUNT", limit);
    const nowSeconds = Math.floor(Date.now() / 1000);
    const ttlPipeline = this.redis.pipeline();
    for (const key of keys) {
      ttlPipeline.ttl(key);
    }
    const ttlResults = await ttlPipeline.exec();

    const mapped = keys.map((key, idx) => {
      const ttlRaw = ttlResults?.[idx]?.[1];
      const ttl = typeof ttlRaw === "number" ? ttlRaw : -1;
      return {
        name: key,
        expiration: ttl > 0 ? nowSeconds + ttl : undefined
      };
    });

    return {
      keys: mapped,
      list_complete: nextCursor === "0",
      cursor: nextCursor
    };
  }
}
