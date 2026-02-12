export const chat = {
  title: "チャット",
  description: "WebSocket チャット",
  welcomeTitle: "ようこそ",
  sidebar: {
    newConversation: "新しい会話",
    conversationsCount: "{count} 件の会話",
    noConversations: "まだ会話がありません。",
    rename: "名前変更",
    renamePrompt: "会話の名前を変更",
  },
  connection: {
    connected: "接続中",
    disconnected: "未接続",
  },
  emptyState: "左側で会話を作成して開始してください。",
  messages: {
    loadMore: "さらに読み込む",
    noMessages: "まだメッセージがありません。",
  },
  composer: {
    typeMessage: "メッセージを入力…",
    connecting: "接続中…",
    send: "送信",
  },
} as const;
