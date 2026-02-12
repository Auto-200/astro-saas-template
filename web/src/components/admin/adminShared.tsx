import React, { useEffect, useRef, useState } from "react";
import { useT } from "../i18n/I18nProvider";

export function classNames(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

export const CARD_CLASS = "rounded-xl border border-border bg-card p-5 text-card-foreground shadow-sm";
export const INPUT_CLASS =
  "h-10 w-full rounded-md border border-input bg-background px-3 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";
export const SELECT_CLASS = INPUT_CLASS;
export const TEXTAREA_CLASS =
  "w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";
export const BUTTON_OUTLINE_CLASS =
  "inline-flex h-10 items-center justify-center rounded-md border border-input bg-background px-4 text-sm font-medium shadow-sm transition hover:bg-accent hover:text-accent-foreground";
export const BUTTON_PRIMARY_CLASS =
  "inline-flex h-10 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground shadow-sm transition hover:opacity-90";
export const BUTTON_DESTRUCTIVE_CLASS =
  "inline-flex h-10 items-center justify-center rounded-md bg-destructive px-4 text-sm font-medium text-white shadow-sm transition hover:opacity-90";
export const STATUS_BOX_CLASS = "rounded-md border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground";
export const ERROR_BOX_CLASS = "rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive";

export function useApiJson() {
  const t = useT();
  return async function apiJson<T>(input: string, init?: RequestInit): Promise<T> {
    const res = await fetch(input, { credentials: "include", ...init });
    const data = (await res.json().catch(() => null)) as unknown;
    if (!res.ok) {
      const errorMessage =
        typeof data === "object" && data && "error" in data && typeof (data as any).error === "string"
          ? (data as any).error
          : t("errors.requestFailed", { status: res.status });
      throw new Error(errorMessage);
    }
    return data as T;
  };
}

export function Page({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="px-6 py-6">
      <h1 className="text-2xl font-bold">{title}</h1>
      <div className="mt-4">{children}</div>
    </div>
  );
}

export function listToLines(list: string[] | null | undefined) {
  return (list ?? []).join("\n");
}

export function linesToList(input: string) {
  return input
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

export function Modal(props: { title: string; children: React.ReactNode; onClose: () => void }) {
  const t = useT();
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-5xl rounded-2xl border border-border bg-popover p-6 text-popover-foreground shadow-2xl">
        <div className="flex items-center justify-between gap-4">
          <div className="text-lg font-semibold">{props.title}</div>
          <button className="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground" onClick={props.onClose}>
            {t("common.close")}
          </button>
        </div>
        <div className="mt-4">{props.children}</div>
      </div>
    </div>
  );
}

export function MediaPicker(props: { onPick: (url: string) => void; onClose: () => void }) {
  const t = useT();
  const apiJson = useApiJson();
  const [objects, setObjects] = useState<Array<{ key: string; url: string; size: number; uploaded: string | null }>>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const load = async (cursorParam?: string | null) => {
    setIsLoading(true);
    setError(null);
    try {
      const url =
        "/api/admin/media" + (cursorParam ? `?cursor=${encodeURIComponent(cursorParam)}` : "");
      const res = await apiJson<{ objects: any[]; cursor: string | null; truncated: boolean }>(url);
      setObjects(res.objects);
      setCursor(res.cursor);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("admin.media.loadFailed"));
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    load(null);
  }, []);

  return (
    <Modal title={t("admin.media.title")} onClose={props.onClose}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <input ref={fileRef} type="file" accept="image/*" className="text-sm text-muted-foreground" />
          <button
            className={BUTTON_PRIMARY_CLASS}
            onClick={async () => {
              const f = fileRef.current?.files?.[0];
              if (!f) return;
              setError(null);
              try {
                const fd = new FormData();
                fd.set("file", f);
                const res = await apiJson<{ key: string; url: string }>("/api/admin/media/upload", { method: "POST", body: fd });
                await load(null);
                props.onPick(res.url);
              } catch (e) {
                setError(e instanceof Error ? e.message : t("admin.media.uploadFailed"));
              }
            }}
          >
            {t("admin.media.uploadInsert")}
          </button>
          <button
            className={BUTTON_OUTLINE_CLASS}
            onClick={() => load(null)}
          >
            {t("common.refresh")}
          </button>
        </div>

        {error ? <div className={ERROR_BOX_CLASS}>{error}</div> : null}

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {isLoading ? (
            <div className="text-sm text-muted-foreground">{t("common.loading")}</div>
          ) : objects.length ? (
            objects.map((o) => (
              <button
                key={o.key}
                className="group overflow-hidden rounded-xl border border-border bg-card text-left shadow-sm transition hover:bg-accent"
                onClick={() => props.onPick(o.url)}
              >
                <div className="aspect-video bg-muted">
                  <img src={o.url} alt="" className="h-full w-full object-cover" />
                </div>
                <div className="p-3">
                  <div className="truncate text-xs font-mono">{o.key}</div>
                  <div className="mt-1 text-xs text-muted-foreground">{o.uploaded ? new Date(o.uploaded).toLocaleString() : ""}</div>
                </div>
              </button>
            ))
          ) : (
            <div className="text-sm text-muted-foreground">{t("admin.media.none")}</div>
          )}
        </div>

        {cursor ? (
          <button
            className="self-start text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
            onClick={() => load(cursor)}
          >
            {t("admin.media.loadMore")}
          </button>
        ) : null}
      </div>
    </Modal>
  );
}

