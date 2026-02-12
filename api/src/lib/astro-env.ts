import type { Env } from "../env";

export function getEnvFromAstroLocals(locals: unknown): Env {
  const runtime = (locals as { runtime?: { env?: unknown } } | null)?.runtime;
  return (runtime?.env ?? {}) as Env;
}

