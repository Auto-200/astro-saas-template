import type { Env } from "../../env";

export function getEmailVerificationTokenKey(token: string) {
  return `verify-email:${token}`;
}

export function getPasswordResetTokenKey(token: string) {
  return `reset-password:${token}`;
}

type StoredToken = {
  userId: string;
  expiresAt: string;
  email?: string;
};

export async function putToken(params: { env: Env; key: string; userId: string; expiresAt: Date; email?: string }) {
  if (!params.env.KV) throw new Error("KV binding is missing");
  await params.env.KV.put(
    params.key,
    JSON.stringify(
      {
        userId: params.userId,
        expiresAt: params.expiresAt.toISOString(),
        ...(params.email ? { email: params.email } : {}),
      } satisfies StoredToken
    ),
    { expirationTtl: Math.floor((params.expiresAt.getTime() - Date.now()) / 1000) }
  );
}

export async function getToken(params: { env: Env; key: string }): Promise<StoredToken | null> {
  if (!params.env.KV) throw new Error("KV binding is missing");
  const raw = await params.env.KV.get(params.key);
  if (!raw) return null;
  return JSON.parse(raw) as StoredToken;
}

export async function deleteToken(params: { env: Env; key: string }) {
  if (!params.env.KV) throw new Error("KV binding is missing");
  await params.env.KV.delete(params.key);
}
