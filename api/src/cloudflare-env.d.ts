declare namespace Cloudflare {
  interface Env {
    KV?: KVNamespace;
    DB?: D1Database;
    BLOG_STORAGE?: R2Bucket;
    AGENT_CONVERSATION_WS?: DurableObjectNamespace;

    OPENAI_API_KEY?: string;
    OPENAI_API_BASE_URL?: string;
    OPENAI_MODEL?: string;

    GOOGLE_CLIENT_ID?: string;
    GOOGLE_CLIENT_SECRET?: string;

    STRIPE_SECRET_KEY?: string;
    STRIPE_WEBHOOK_SECRET?: string;
    STRIPE_PUBLISHABLE_KEY?: string;

    TURNSTILE_SECRET_KEY?: string;
    TURNSTILE_SITE_KEY?: string;
    NEXT_PUBLIC_TURNSTILE_SITE_KEY?: string;

    RESEND_API_KEY?: string;
    EMAIL_FROM?: string;
    SITE_URL?: string;
    DEV_ADMIN_TOKEN?: string;
    APP_ENV?: string;
    NODE_ENV?: string;
  }
}
