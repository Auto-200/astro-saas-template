export const chat = {
  title: "聊天",
  description: "WebSocket 聊天",
  welcomeTitle: "欢迎",
  sidebar: {
    newConversation: "新建对话",
    conversationsCount: "{count} 个对话",
    noConversations: "还没有对话。",
    rename: "重命名",
    renamePrompt: "重命名对话",
  },
  connection: {
    connected: "已连接",
    disconnected: "未连接",
  },
  emptyState: "先在左侧创建一个对话开始聊天。",
  messages: {
    loadMore: "加载更多",
    noMessages: "还没有消息。",
  },
  composer: {
    typeMessage: "输入消息…",
    connecting: "连接中…",
    send: "发送",
  },
} as const;
