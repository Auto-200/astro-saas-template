export const marketing = {
  home: {
    badge: "Astro + React + Cloudflare Workers",
    title: "又快又能吃 SEO 的 SaaS",
    description: "SEO 友好的营销/博客 + 重交互 Dashboard，一套代码部署到 Cloudflare Worker。",
    cta: {
      register: "注册",
      signIn: "登录",
      readBlog: "看博客",
      goDashboard: "去控制台",
    },
    features: {
      title: "核心能力",
      items: [
        "同域名 /api/* + SSR + WebSocket（一个 Worker）",
        "博客后台 + Markdown 编辑器 + 图片上传",
        "登录/注册/验证邮箱/忘记密码 + Google OAuth",
        "多租户团队 + 权限（RBAC）",
        "积分计费 + Stripe 支付 + Webhook 幂等",
      ],
    },
  },
  about: {
    title: "关于",
    description: "关于这个 SaaS 模板",
    heading: "关于",
    lead: "这是一个用 Astro 做 SEO 页面，用 React 做重交互 Dashboard，并且最终只部署成一个 Cloudflare Worker 的 SaaS 模板。",
    tipTitle: "提示",
    tips: [
      "博客是 SEO 核心：/blog、/zh/blog、/ja/blog。",
      "Dashboard 是重交互：路径在 /dashboard。",
      "API 同域名：路径在 /api/*。",
    ],
    cta: {
      blog: "去看博客",
      home: "返回首页",
    },
  },
  contact: {
    title: "联系",
    description: "联系我们",
    heading: "联系",
    lead: "如果你对 {siteName} 有任何问题，可以通过下面的邮箱联系我们。",
    emailLabel: "邮箱",
    replySoon: "我们会尽快回复。",
  },
} as const;
