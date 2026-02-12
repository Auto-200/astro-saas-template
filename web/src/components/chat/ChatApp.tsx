import React, { useEffect, useMemo, useRef, useState } from "react";
import { useAIChatDO } from "../../hooks/useAIChatDO";
import type { UIMessage } from "../../types/websocket-message";
import ThemeSwitch from "../ui/ThemeSwitch";
import { I18nProvider, useT } from "../i18n/I18nProvider";
import { LocaleSwitch } from "../i18n/LocaleSwitch";
import { type Locale } from "@pkg/shared";

type Props = {
  locale: Locale;
  initialSearch: string;
};

type Conversation = {
  id: string;
  title: string;
  durableObjectId: string;
  updatedAt: string;
  createdAt: string;
};

function useApiJson() {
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

function classNames(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

function getConvFromSearch(search: string) {
  const sp = new URLSearchParams(search.startsWith("?") ? search : `?${search}`);
  return sp.get("conv");
}

function setConvInUrl(conv: string | null) {
  const url = new URL(window.location.href);
  if (conv) url.searchParams.set("conv", conv);
  else url.searchParams.delete("conv");
  window.history.pushState({}, "", url.toString());
}

function MessageBubble({ msg }: { msg: UIMessage }) {
  const text = msg.parts?.find((p) => p.type === "text")?.text ?? "";
  const isUser = msg.role === "user";
  return (
    <div className={classNames("flex", isUser ? "justify-end" : "justify-start")}>
      <div
        className={classNames(
          "max-w-[85%] whitespace-pre-wrap rounded-2xl px-4 py-2 text-sm",
          isUser ? "bg-primary text-primary-foreground" : "border border-border bg-muted text-foreground"
        )}
      >
        {text}
      </div>
    </div>
  );
}

function ChatAppInner(props: { initialSearch: string }) {
  const t = useT();
  const apiJson = useApiJson();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [isLoadingConversations, setIsLoadingConversations] = useState(true);
  const [conv, setConv] = useState<string | null>(() => (typeof window === "undefined" ? getConvFromSearch(props.initialSearch) : null));

  const currentConversationId = conv ?? `conv-${Date.now()}`;

  const { messages, isConnected, isLoading, isLoadingMore, hasMore, error, sendMessage, loadMore } = useAIChatDO({
    conversationId: currentConversationId,
    autoConnect: true,
  });

  const [input, setInput] = useState("");
  const listRef = useRef<HTMLDivElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const shouldAutoScrollRef = useRef(true);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setConv(getConvFromSearch(window.location.search));
    const onPop = () => setConv(getConvFromSearch(window.location.search));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    (async () => {
      setIsLoadingConversations(true);
      try {
        const data = await apiJson<{ conversations: Conversation[] }>("/api/agent/conversations");
        setConversations(data.conversations);
      } catch {
        setConversations([]);
      } finally {
        setIsLoadingConversations(false);
      }
    })();
  }, []);

  useEffect(() => {
    if (!shouldAutoScrollRef.current) return;
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  const currentTitle = useMemo(() => {
    if (!conv) return t("chat.welcomeTitle");
    const c = conversations.find((x) => x.durableObjectId === conv);
    return c?.title || t("chat.title");
  }, [conv, conversations, t]);

  const handleCreateConversation = async () => {
    const res = await apiJson<{ conversation: Conversation }>("/api/agent/conversations", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    setConversations((prev) => [res.conversation, ...prev]);
    setConv(res.conversation.durableObjectId);
    setConvInUrl(res.conversation.durableObjectId);
  };

  const handleSelectConversation = (c: Conversation) => {
    setConv(c.durableObjectId);
    setConvInUrl(c.durableObjectId);
    shouldAutoScrollRef.current = true;
  };

  const handleDeleteConversation = async (c: Conversation) => {
    await apiJson(`/api/agent/conversations/${encodeURIComponent(c.id)}`, { method: "DELETE" });
    setConversations((prev) => prev.filter((x) => x.id !== c.id));
    if (conv === c.durableObjectId) {
      setConv(null);
      setConvInUrl(null);
    }
  };

  const handleRenameConversation = async (c: Conversation, title: string) => {
    const trimmed = title.trim();
    if (!trimmed) return;
    const res = await apiJson<{ conversation: Conversation }>(`/api/agent/conversations/${encodeURIComponent(c.id)}/title`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: trimmed }),
    });
    setConversations((prev) => prev.map((x) => (x.id === c.id ? { ...x, title: res.conversation.title } : x)));
  };

  return (
    <div className="flex min-h-svh bg-background text-foreground">
      <aside className="w-72 shrink-0 border-r border-border bg-sidebar text-sidebar-foreground">
        <div className="border-b border-border p-4">
          <button
            className="inline-flex h-10 w-full items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground shadow-sm transition hover:opacity-90"
            onClick={handleCreateConversation}
          >
            {t("chat.sidebar.newConversation")}
          </button>
        </div>

        <div className="p-3 text-xs text-muted-foreground">
          {isLoadingConversations
            ? t("common.loading")
            : t("chat.sidebar.conversationsCount", { count: conversations.length })}
        </div>

        <div className="space-y-1 px-2 pb-4">
          {conversations.map((c) => {
            const active = conv === c.durableObjectId;
            return (
              <div
                key={c.id}
                className={classNames(
                  "group rounded-md px-3 py-2",
                  active ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                )}
              >
                <button className="w-full text-left" onClick={() => handleSelectConversation(c)}>
                  <div className="truncate text-sm font-medium">{c.title}</div>
                  <div className="mt-1 truncate text-xs opacity-80">{c.durableObjectId}</div>
                </button>
                <div className="mt-2 flex gap-2 opacity-0 group-hover:opacity-100">
                  <button
                    className="text-xs underline underline-offset-4 opacity-80 hover:opacity-100"
                    onClick={async () => {
                      const next = window.prompt(t("chat.sidebar.renamePrompt"), c.title);
                      if (typeof next === "string") await handleRenameConversation(c, next);
                    }}
                  >
                    {t("chat.sidebar.rename")}
                  </button>
                  <button
                    className="text-xs underline underline-offset-4 opacity-80 hover:opacity-100"
                    onClick={() => handleDeleteConversation(c)}
                  >
                    {t("common.delete")}
                  </button>
                </div>
              </div>
            );
          })}
          {!isLoadingConversations && conversations.length === 0 ? (
            <div className="px-3 py-6 text-sm text-muted-foreground">{t("chat.sidebar.noConversations")}</div>
          ) : null}
        </div>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-40 flex items-center justify-between border-b border-border bg-background/70 px-6 py-4 backdrop-blur supports-[backdrop-filter]:bg-background/50">
          <div>
            <div className="text-xs text-muted-foreground">{t("chat.title")}</div>
            <div className="text-lg font-semibold tracking-tight">{currentTitle}</div>
          </div>
          <div className="flex items-center gap-3">
            <ThemeSwitch />
            <LocaleSwitch />
            <div
              className={classNames(
                "rounded-full border px-2 py-0.5 text-xs",
                isConnected ? "border-border bg-muted text-foreground" : "border-border bg-background text-muted-foreground"
              )}
            >
              {isConnected ? t("chat.connection.connected") : t("chat.connection.disconnected")}
            </div>
            <a className="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground" href="/dashboard">
              {t("common.back")}
            </a>
          </div>
        </header>

        {!conv ? (
          <div className="flex flex-1 items-center justify-center p-8">
            <div className="max-w-md text-center">
              <div className="text-4xl font-semibold tracking-tight">{t("chat.title")}</div>
              <div className="mt-3 text-sm text-muted-foreground">{t("chat.emptyState")}</div>
            </div>
          </div>
        ) : (
          <>
            <div
              ref={listRef}
              className="flex-1 overflow-y-auto px-6 py-6"
              onScroll={() => {
                const el = listRef.current;
                if (!el) return;
                const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
                shouldAutoScrollRef.current = nearBottom;
              }}
            >
              {hasMore ? (
                <div className="mb-4 flex justify-center">
                  <button
                    className="h-8 rounded-md border border-input bg-background px-3 text-xs shadow-sm transition hover:bg-accent hover:text-accent-foreground"
                    disabled={isLoadingMore}
                    onClick={() => loadMore()}
                  >
                    {isLoadingMore ? t("common.loading") : t("chat.messages.loadMore")}
                  </button>
                </div>
              ) : null}

              <div className="space-y-3">
                {messages.length === 0 ? <div className="text-sm text-muted-foreground">{t("chat.messages.noMessages")}</div> : null}
                {messages.map((m) => (
                  <MessageBubble key={m.id} msg={m} />
                ))}
              </div>
              <div ref={endRef} />
            </div>

            <div className="border-t border-border px-6 py-4">
              {error ? (
                <div className="mb-3 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                  {error.message}
                </div>
              ) : null}
              <div className="flex gap-3">
                <textarea
                  className="min-h-[44px] flex-1 resize-none rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                  value={input}
                  placeholder={isConnected ? t("chat.composer.typeMessage") : t("chat.composer.connecting")}
                  disabled={!isConnected}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      if (!input.trim() || !isConnected || isLoading) return;
                      shouldAutoScrollRef.current = true;
                      sendMessage(input);
                      setInput("");
                    }
                  }}
                />
                <button
                  className={classNames(
                    "inline-flex h-11 items-center justify-center rounded-md px-4 text-sm font-medium shadow-sm transition focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                    !isConnected || isLoading
                      ? "bg-muted text-muted-foreground"
                      : "bg-primary text-primary-foreground hover:opacity-90"
                  )}
                  disabled={!isConnected || isLoading}
                  onClick={() => {
                    if (!input.trim() || !isConnected || isLoading) return;
                    shouldAutoScrollRef.current = true;
                    sendMessage(input);
                    setInput("");
                  }}
                >
                  {t("chat.composer.send")}
                </button>
              </div>
            </div>
          </>
        )}
      </main>
    </div>
  );
}

export default function ChatApp(props: Props) {
  return (
    <I18nProvider locale={props.locale}>
      <ChatAppInner initialSearch={props.initialSearch} />
    </I18nProvider>
  );
}
