import { defaultLocale, type Locale } from "./constants";
import { MESSAGES } from "./messages";

type Primitive = string | number | boolean | null | undefined;
type Vars = Record<string, Primitive>;

function getNestedValue(obj: unknown, key: string): unknown {
  const parts = key.split(".");
  let current: unknown = obj;
  for (const part of parts) {
    if (!current || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

function applyVars(template: string, vars?: Vars) {
  if (!vars) return template;
  let out = template;
  for (const [k, v] of Object.entries(vars)) {
    out = out.replaceAll(`{${k}}`, String(v ?? ""));
  }
  return out;
}

export function t(locale: Locale, key: string, vars?: Vars): string {
  const raw = getMessage(locale, key);
  return typeof raw === "string" ? applyVars(raw, vars) : key;
}

export function makeT(locale: Locale) {
  return (key: string, vars?: Vars) => t(locale, key, vars);
}

export function getMessage(locale: Locale, key: string): unknown {
  const primary = (MESSAGES as Record<string, unknown>)[locale] ?? MESSAGES[defaultLocale];
  const fallback = MESSAGES[defaultLocale];

  const raw = getNestedValue(primary, key);
  if (raw !== undefined) return raw;

  return getNestedValue(fallback, key);
}
