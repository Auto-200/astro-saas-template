export const chat = {
  title: "Chat",
  description: "WebSocket chat",
  welcomeTitle: "Welcome",
  sidebar: {
    newConversation: "New conversation",
    conversationsCount: "{count} conversations",
    noConversations: "No conversations yet.",
    rename: "Rename",
    renamePrompt: "Rename conversation",
  },
  connection: {
    connected: "connected",
    disconnected: "disconnected",
  },
  emptyState: "Create a conversation on the left to start.",
  messages: {
    loadMore: "Load more",
    noMessages: "No messages yet.",
  },
  composer: {
    typeMessage: "Type a message…",
    connecting: "Connecting…",
    send: "Send",
  },
} as const;
