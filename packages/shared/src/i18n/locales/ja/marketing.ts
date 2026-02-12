export const marketing = {
  home: {
    badge: "Astro + React + Cloudflare Workers",
    title: "速くて、SEO にも強い SaaS",
    description: "SEO 向けのマーケ/ブログ + 快適なダッシュボード。Cloudflare Worker 1つで動きます。",
    cta: {
      register: "アカウント作成",
      signIn: "ログイン",
      readBlog: "ブログを見る",
      goDashboard: "ダッシュボードへ",
    },
    features: {
      title: "できること",
      items: [
        "同一ドメイン /api/* + SSR + WebSocket（Worker 1つ）",
        "ブログ管理 + Markdown エディタ + 画像アップロード",
        "認証フロー + メール認証 + Google OAuth",
        "チーム（マルチテナント）+ RBAC 権限",
        "クレジット課金 + Stripe + Webhook 冪等",
      ],
    },
  },
  about: {
    title: "概要",
    description: "この SaaS テンプレートについて",
    heading: "概要",
    lead: "Astro で SEO ページ、React でダッシュボード。Cloudflare Worker 1つでデプロイできる SaaS テンプレートです。",
    tipTitle: "ヒント",
    tips: [
      "ブログは SEO の中心：/blog、/zh/blog、/ja/blog。",
      "ダッシュボード：/dashboard。",
      "API：/api/*。",
    ],
    cta: {
      blog: "ブログへ",
      home: "ホームへ戻る",
    },
  },
  contact: {
    title: "お問い合わせ",
    description: "お問い合わせ",
    heading: "お問い合わせ",
    lead: "{siteName} についてご質問があれば、以下のメールでご連絡ください。",
    emailLabel: "メール",
    replySoon: "できるだけ早く返信します。",
  },
} as const;
