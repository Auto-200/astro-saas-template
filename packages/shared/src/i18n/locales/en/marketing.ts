export const marketing = {
  home: {
    badge: "Astro + React + Cloudflare Workers",
    title: "Fast SaaS that still wins SEO",
    description: "SEO-friendly marketing/blog + fast interactive dashboard, deployed as a single Cloudflare Worker.",
    cta: {
      register: "Create account",
      signIn: "Sign in",
      readBlog: "Read the blog",
      goDashboard: "Go to dashboard",
    },
    features: {
      title: "What you get",
      items: [
        "Same-origin /api/* + SSR + WebSocket (one Worker)",
        "Blog admin + Markdown editor + image uploads",
        "Auth flows + email verification + Google OAuth",
        "Teams (multi-tenant) + RBAC permissions",
        "Credits billing + Stripe + idempotent webhook",
      ],
    },
  },
  about: {
    title: "About",
    description: "About this SaaS template",
    heading: "About",
    lead: "This is a SaaS template that uses Astro for SEO pages, React for an interactive dashboard, and deploys as a single Cloudflare Worker.",
    tipTitle: "Tip",
    tips: [
      "Blog is the SEO core: /blog, /zh/blog, /ja/blog.",
      "Dashboard is interactive: /dashboard.",
      "API is same-origin: /api/*.",
    ],
    cta: {
      blog: "Go to blog",
      home: "Back home",
    },
  },
  contact: {
    title: "Contact",
    description: "Contact us",
    heading: "Contact",
    lead: "If you have any questions about {siteName}, reach out via email below.",
    emailLabel: "Email",
    replySoon: "We’ll get back to you as soon as possible.",
  },
} as const;
