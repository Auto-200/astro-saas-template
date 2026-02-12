import type { Env } from "../../env";
import * as ipaddrNs from "ipaddr.js";

// ipaddr.js is CommonJS in some environments. In pure ESM (like Node), a `import * as`
// will expose it under `.default`. In bundled Workers output it may expose named exports.
// This keeps runtime behavior consistent.
const ipaddr: typeof ipaddrNs = (ipaddrNs as any).default ?? ipaddrNs;

export type RateLimitResult = { ok: true } | { ok: false; retryAfterSeconds: number };

function getClientIp(request: Request) {
  return (
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

function normalizeIpForRateLimit(ip: string): string {
  if (!ip || ip === "unknown") return "unknown";

  try {
    const parsed = ipaddr.parse(ip);
    if (parsed.kind() === "ipv6") {
      const ipv6 = parsed as ipaddrNs.IPv6;
      if (ipv6.isIPv4MappedAddress()) {
        return ipv6.toIPv4Address().toString();
      }
      // Cloudflare follows best practice of /64 for "a single device/network"
      const bytes = ipv6.toByteArray();
      for (let i = 8; i < bytes.length; i++) bytes[i] = 0;
      return ipaddr.fromByteArray(bytes).toNormalizedString();
    }
    return parsed.toString();
  } catch {
    return ip;
  }
}

export async function checkRateLimit(params: {
  env: Env;
  request: Request;
  key: string;
  limit: number;
  windowSeconds: number;
}): Promise<RateLimitResult> {
  if (!params.env.KV) return { ok: true };

  const ip = normalizeIpForRateLimit(getClientIp(params.request));
  const nowSeconds = Math.floor(Date.now() / 1000);
  const window = Math.floor(nowSeconds / params.windowSeconds);
  const kvKey = `rl:${params.key}:${ip}:${window}`;

  const raw = await params.env.KV.get(kvKey).catch(() => null);
  const current = raw ? Number.parseInt(raw, 10) : 0;

  if (Number.isFinite(current) && current >= params.limit) {
    const nextWindowStart = (window + 1) * params.windowSeconds;
    const retryAfterSeconds = Math.max(1, nextWindowStart - nowSeconds);
    return { ok: false, retryAfterSeconds };
  }

  const next = Number.isFinite(current) ? current + 1 : 1;
  await params.env.KV.put(kvKey, String(next), { expirationTtl: params.windowSeconds + 5 }).catch(() => {});
  return { ok: true };
}
