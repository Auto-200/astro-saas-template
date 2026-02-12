export const THEME_COOKIE_NAME = "vite-ui-theme";

export type ThemePreference = "light" | "dark" | "system";

function getCookieValue(cookieHeader: string, name: string) {
  const parts = cookieHeader.split(";").map((p) => p.trim());
  for (const p of parts) {
    if (!p) continue;
    const eqIndex = p.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = p.slice(0, eqIndex).trim();
    if (key !== name) continue;
    try {
      return decodeURIComponent(p.slice(eqIndex + 1).trim());
    } catch {
      return p.slice(eqIndex + 1).trim();
    }
  }
  return null;
}

export function getThemePreferenceFromRequest(request: Request): ThemePreference {
  const cookieHeader = request.headers.get("cookie") ?? "";
  const raw = (getCookieValue(cookieHeader, THEME_COOKIE_NAME) ?? "system").toLowerCase();
  if (raw === "dark" || raw === "light" || raw === "system") return raw;
  return "system";
}

export function getThemeClassFromRequest(request: Request): "light" | "dark" | "" {
  const theme = getThemePreferenceFromRequest(request);
  return theme === "dark" || theme === "light" ? theme : "";
}

