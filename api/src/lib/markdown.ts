import { marked } from "marked";

function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function isSafeUrl(url: string) {
  const trimmed = url.trim().toLowerCase();
  if (!trimmed) return false;
  if (trimmed.startsWith("/")) return true;
  if (trimmed.startsWith("#")) return true;
  if (trimmed.startsWith("http://")) return true;
  if (trimmed.startsWith("https://")) return true;
  if (trimmed.startsWith("mailto:")) return true;
  return false;
}

const renderer = new marked.Renderer();

// Do not allow raw HTML in markdown content.
renderer.html = (token: unknown) => {
  const text = typeof token === "string" ? token : (token as { text?: string })?.text ?? "";
  return escapeHtml(text);
};

renderer.link = (token: unknown) => {
  const t = token as { href?: string; title?: string; text?: string };
  const href = t.href ?? "";
  const safeHref = href && isSafeUrl(href) ? href : "#";
  const title = t.title ?? "";
  const label = escapeHtml(t.text ?? "");
  const titleAttr = title ? ` title="${escapeAttr(title)}"` : "";
  const rel = ' rel="nofollow noopener noreferrer"';
  const target = safeHref.startsWith("http") ? ' target="_blank"' : "";
  return `<a href="${escapeAttr(safeHref)}"${titleAttr}${rel}${target}>${label}</a>`;
};

renderer.image = (token: unknown) => {
  const t = token as { href?: string; title?: string; text?: string };
  const href = t.href ?? "";
  const safeSrc = href && isSafeUrl(href) ? href : "";
  if (!safeSrc) return "";
  const title = t.title ?? "";
  const titleAttr = title ? ` title="${escapeAttr(title)}"` : "";
  const alt = escapeAttr(t.text ?? "");
  return `<img src="${escapeAttr(safeSrc)}" alt="${alt}"${titleAttr} loading="lazy" decoding="async" />`;
};

function escapeAttr(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

marked.setOptions({
  gfm: true,
  breaks: true,
  renderer,
});

export function renderMarkdownToHtml(markdown: string) {
  return marked.parse(markdown ?? "") as string;
}
