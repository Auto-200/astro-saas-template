-- Initial Postgres schema for Docker version.

BEGIN;

-- Enums
CREATE TYPE role_enum AS ENUM ('admin', 'user');
CREATE TYPE credit_transaction_type_enum AS ENUM ('PURCHASE', 'USAGE', 'MONTHLY_REFRESH');
CREATE TYPE stripe_webhook_event_status_enum AS ENUM ('processing', 'ok', 'failed');
CREATE TYPE purchasable_item_type_enum AS ENUM ('COMPONENT');
CREATE TYPE blog_status_enum AS ENUM ('draft', 'published', 'archived');
CREATE TYPE organization_type_enum AS ENUM ('Organization', 'Person');
CREATE TYPE sitemap_change_freq_enum AS ENUM ('always', 'hourly', 'daily', 'weekly', 'monthly', 'yearly', 'never');
CREATE TYPE default_twitter_card_enum AS ENUM ('summary', 'summary_large_image', 'app', 'player');
CREATE TYPE agent_message_role_enum AS ENUM ('user', 'assistant', 'system');

-- Core tables
CREATE TABLE "user" (
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "updateCounter" integer NOT NULL DEFAULT 0,
  "id" text PRIMARY KEY,
  "firstName" text,
  "lastName" text,
  "email" text,
  "passwordHash" text,
  "role" role_enum NOT NULL DEFAULT 'user',
  "emailVerified" timestamptz,
  "signUpIpAddress" text,
  "googleAccountId" text,
  "avatar" text,
  "currentCredits" integer NOT NULL DEFAULT 0,
  "lastCreditRefreshAt" timestamptz,
  "preferredLocale" text NOT NULL DEFAULT 'en'
);

CREATE UNIQUE INDEX "user_email_unique" ON "user" ("email");
CREATE INDEX "email_idx" ON "user" ("email");
CREATE INDEX "google_account_id_idx" ON "user" ("googleAccountId");
CREATE INDEX "role_idx" ON "user" ("role");

CREATE TABLE "tags" (
  "tag" text NOT NULL,
  "path" text NOT NULL
);

CREATE UNIQUE INDEX "tags_tag_path_unique" ON "tags" ("tag", "path");

CREATE TABLE "revalidations" (
  "tag" text NOT NULL,
  "revalidatedAt" timestamptz NOT NULL
);

CREATE UNIQUE INDEX "revalidations_tag_unique" ON "revalidations" ("tag");

CREATE TABLE "credit_transaction" (
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "updateCounter" integer NOT NULL DEFAULT 0,
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id"),
  "amount" integer NOT NULL,
  "remainingAmount" integer NOT NULL DEFAULT 0,
  "type" credit_transaction_type_enum NOT NULL,
  "description" text NOT NULL,
  "expirationDate" timestamptz,
  "expirationDateProcessedAt" timestamptz,
  "paymentIntentId" text
);

CREATE INDEX "credit_transaction_user_id_idx" ON "credit_transaction" ("userId");
CREATE INDEX "credit_transaction_type_idx" ON "credit_transaction" ("type");
CREATE INDEX "credit_transaction_created_at_idx" ON "credit_transaction" ("createdAt");
CREATE INDEX "credit_transaction_expiration_date_idx" ON "credit_transaction" ("expirationDate");
CREATE INDEX "credit_transaction_payment_intent_id_idx" ON "credit_transaction" ("paymentIntentId");

CREATE TABLE "stripe_webhook_event" (
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "updateCounter" integer NOT NULL DEFAULT 0,
  "id" text PRIMARY KEY,
  "stripeEventId" text NOT NULL,
  "type" text NOT NULL,
  "status" stripe_webhook_event_status_enum NOT NULL,
  "processedAt" timestamptz,
  "lastError" text
);

CREATE UNIQUE INDEX "stripe_webhook_event_stripe_event_id_unique" ON "stripe_webhook_event" ("stripeEventId");
CREATE INDEX "stripe_webhook_event_stripe_event_id_idx" ON "stripe_webhook_event" ("stripeEventId");
CREATE INDEX "stripe_webhook_event_type_idx" ON "stripe_webhook_event" ("type");
CREATE INDEX "stripe_webhook_event_status_idx" ON "stripe_webhook_event" ("status");
CREATE INDEX "stripe_webhook_event_created_at_idx" ON "stripe_webhook_event" ("createdAt");

CREATE TABLE "purchased_item" (
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "updateCounter" integer NOT NULL DEFAULT 0,
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id"),
  "itemType" purchasable_item_type_enum NOT NULL,
  "itemId" text NOT NULL,
  "purchasedAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX "purchased_item_user_id_idx" ON "purchased_item" ("userId");
CREATE INDEX "purchased_item_type_idx" ON "purchased_item" ("itemType");
CREATE INDEX "purchased_item_user_item_idx" ON "purchased_item" ("userId", "itemType", "itemId");

CREATE TABLE "team" (
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "updateCounter" integer NOT NULL DEFAULT 0,
  "id" text PRIMARY KEY,
  "name" text NOT NULL,
  "description" text,
  "avatarUrl" text,
  "settings" jsonb,
  "billingEmail" text,
  "planId" text,
  "planExpiresAt" timestamptz,
  "creditBalance" integer NOT NULL DEFAULT 0
);

CREATE TABLE "team_role" (
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "updateCounter" integer NOT NULL DEFAULT 0,
  "id" text PRIMARY KEY,
  "teamId" text NOT NULL REFERENCES "team" ("id"),
  "name" text NOT NULL,
  "description" text,
  "permissions" jsonb NOT NULL,
  "metadata" jsonb,
  "isEditable" boolean NOT NULL DEFAULT true
);

CREATE INDEX "team_role_team_id_idx" ON "team_role" ("teamId");
CREATE UNIQUE INDEX "team_role_name_unique_idx" ON "team_role" ("teamId", "name");

CREATE TABLE "team_membership" (
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "updateCounter" integer NOT NULL DEFAULT 0,
  "id" text PRIMARY KEY,
  "teamId" text NOT NULL REFERENCES "team" ("id"),
  "userId" text NOT NULL REFERENCES "user" ("id"),
  "roleId" text NOT NULL,
  "isSystemRole" boolean NOT NULL DEFAULT true,
  "invitedBy" text REFERENCES "user" ("id"),
  "invitedAt" timestamptz,
  "joinedAt" timestamptz,
  "expiresAt" timestamptz,
  "isActive" boolean NOT NULL DEFAULT true
);

CREATE INDEX "team_membership_team_id_idx" ON "team_membership" ("teamId");
CREATE INDEX "team_membership_user_id_idx" ON "team_membership" ("userId");
CREATE UNIQUE INDEX "team_membership_unique_idx" ON "team_membership" ("teamId", "userId");

CREATE TABLE "team_invitation" (
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "updateCounter" integer NOT NULL DEFAULT 0,
  "id" text PRIMARY KEY,
  "teamId" text NOT NULL REFERENCES "team" ("id"),
  "email" text NOT NULL,
  "roleId" text NOT NULL,
  "isSystemRole" boolean NOT NULL DEFAULT true,
  "token" text NOT NULL,
  "invitedBy" text NOT NULL REFERENCES "user" ("id"),
  "expiresAt" timestamptz NOT NULL,
  "acceptedAt" timestamptz,
  "acceptedBy" text REFERENCES "user" ("id")
);

CREATE UNIQUE INDEX "team_invitation_token_unique" ON "team_invitation" ("token");
CREATE INDEX "team_invitation_team_id_idx" ON "team_invitation" ("teamId");
CREATE INDEX "team_invitation_email_idx" ON "team_invitation" ("email");
CREATE INDEX "team_invitation_token_idx" ON "team_invitation" ("token");

CREATE TABLE "blog_category" (
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "updateCounter" integer NOT NULL DEFAULT 0,
  "id" text PRIMARY KEY,
  "slug" text NOT NULL,
  "names" jsonb NOT NULL,
  "parentId" text REFERENCES "blog_category" ("id"),
  "order" integer NOT NULL DEFAULT 0
);

CREATE UNIQUE INDEX "blog_category_slug_unique" ON "blog_category" ("slug");
CREATE INDEX "blog_category_slug_idx" ON "blog_category" ("slug");
CREATE INDEX "blog_category_parent_idx" ON "blog_category" ("parentId");

CREATE TABLE "blog" (
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "updateCounter" integer NOT NULL DEFAULT 0,
  "id" text PRIMARY KEY,
  "slug" text NOT NULL,
  "authorUserId" text NOT NULL REFERENCES "user" ("id"),
  "status" blog_status_enum NOT NULL DEFAULT 'draft',
  "publishedAt" timestamptz,
  "r2PathPrefix" text NOT NULL,
  "availableLanguages" jsonb NOT NULL,
  "defaultLanguage" text NOT NULL DEFAULT 'en',
  "featuredImage" text,
  "adminNote" text,
  "viewCount" integer NOT NULL DEFAULT 0,
  "categoryId" text REFERENCES "blog_category" ("id")
);

CREATE UNIQUE INDEX "blog_slug_unique" ON "blog" ("slug");
CREATE INDEX "blog_slug_idx" ON "blog" ("slug");
CREATE INDEX "blog_status_idx" ON "blog" ("status");
CREATE INDEX "blog_author_idx" ON "blog" ("authorUserId");
CREATE INDEX "blog_published_at_idx" ON "blog" ("publishedAt");
CREATE INDEX "blog_category_idx" ON "blog" ("categoryId");

CREATE TABLE "blog_translation" (
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "updateCounter" integer NOT NULL DEFAULT 0,
  "id" text PRIMARY KEY,
  "blogId" text NOT NULL REFERENCES "blog" ("id") ON DELETE CASCADE,
  "language" text NOT NULL,
  "title" text NOT NULL,
  "excerpt" text,
  "metaTitle" text,
  "metaDescription" text,
  "keywords" text,
  "r2FilePath" text NOT NULL,
  "contentHash" text
);

CREATE INDEX "blog_translation_blog_id_idx" ON "blog_translation" ("blogId");
CREATE INDEX "blog_translation_language_idx" ON "blog_translation" ("language");
CREATE UNIQUE INDEX "blog_translation_unique_idx" ON "blog_translation" ("blogId", "language");

CREATE TABLE "blog_tag" (
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "updateCounter" integer NOT NULL DEFAULT 0,
  "id" text PRIMARY KEY,
  "slug" text NOT NULL,
  "names" jsonb NOT NULL
);

CREATE UNIQUE INDEX "blog_tag_slug_unique" ON "blog_tag" ("slug");
CREATE INDEX "blog_tag_slug_idx" ON "blog_tag" ("slug");

CREATE TABLE "blog_tag_relation" (
  "id" text PRIMARY KEY,
  "blogId" text NOT NULL REFERENCES "blog" ("id") ON DELETE CASCADE,
  "tagId" text NOT NULL REFERENCES "blog_tag" ("id") ON DELETE CASCADE,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX "blog_tag_relation_blog_idx" ON "blog_tag_relation" ("blogId");
CREATE INDEX "blog_tag_relation_tag_idx" ON "blog_tag_relation" ("tagId");
CREATE UNIQUE INDEX "blog_tag_relation_unique_idx" ON "blog_tag_relation" ("blogId", "tagId");

CREATE TABLE "seo_config" (
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "updateCounter" integer NOT NULL DEFAULT 0,
  "id" text PRIMARY KEY,
  "siteName" text,
  "siteDescription" text,
  "siteUrl" text,
  "defaultLanguage" text DEFAULT 'en',
  "organizationType" organization_type_enum DEFAULT 'Organization',
  "organizationName" text,
  "organizationLogo" text,
  "organizationDescription" text,
  "contactEmail" text,
  "socialLinks" jsonb,
  "robotsAllowPaths" jsonb DEFAULT '[]'::jsonb,
  "robotsDisallowPaths" jsonb DEFAULT '["/admin/", "/dashboard/", "/api/"]'::jsonb,
  "robotsCustomRules" text,
  "sitemapIncludePaths" jsonb DEFAULT '["/"]'::jsonb,
  "sitemapExcludePaths" jsonb DEFAULT '[]'::jsonb,
  "sitemapChangeFreq" sitemap_change_freq_enum DEFAULT 'weekly',
  "sitemapPriority" real DEFAULT 0.5,
  "googleAnalyticsId" text,
  "googleSiteVerification" text,
  "bingSiteVerification" text,
  "defaultOgImage" text,
  "defaultTwitterCard" default_twitter_card_enum DEFAULT 'summary_large_image',
  "defaultKeywords" text,
  "enableStructuredData" boolean DEFAULT true,
  "enableBreadcrumbs" boolean DEFAULT true,
  "enableAuthorSchema" boolean DEFAULT true
);

CREATE TABLE "email_template" (
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "updateCounter" integer NOT NULL DEFAULT 0,
  "id" text PRIMARY KEY,
  "key" text NOT NULL,
  "locale" text NOT NULL,
  "subject" text NOT NULL,
  "html" text NOT NULL,
  "updatedByUserId" text REFERENCES "user" ("id") ON DELETE SET NULL
);

CREATE INDEX "email_template_key_idx" ON "email_template" ("key");
CREATE INDEX "email_template_locale_idx" ON "email_template" ("locale");
CREATE UNIQUE INDEX "email_template_key_locale_unique_idx" ON "email_template" ("key", "locale");

CREATE TABLE "ws_session_ticket" (
  "sessionId" text PRIMARY KEY,
  "userId" text NOT NULL,
  "createdAt" timestamptz NOT NULL,
  "expiresAt" timestamptz NOT NULL
);

CREATE INDEX "ws_session_ticket_user_id_idx" ON "ws_session_ticket" ("userId");
CREATE INDEX "ws_session_ticket_expires_at_idx" ON "ws_session_ticket" ("expiresAt");

CREATE TABLE "agent_conversation" (
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "updateCounter" integer NOT NULL DEFAULT 0,
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "title" text NOT NULL,
  "durableObjectId" text NOT NULL
);

CREATE INDEX "agent_conversation_user_id_idx" ON "agent_conversation" ("userId");
CREATE INDEX "agent_conversation_created_at_idx" ON "agent_conversation" ("createdAt");

CREATE TABLE "agent_message" (
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "updateCounter" integer NOT NULL DEFAULT 0,
  "id" text PRIMARY KEY,
  "conversationId" text NOT NULL REFERENCES "agent_conversation" ("id") ON DELETE CASCADE,
  "role" agent_message_role_enum NOT NULL,
  "content" text NOT NULL,
  "parts" jsonb NOT NULL,
  "toolCalls" jsonb,
  "toolResults" jsonb
);

CREATE INDEX "agent_message_conversation_id_idx" ON "agent_message" ("conversationId");
CREATE INDEX "agent_message_created_at_idx" ON "agent_message" ("createdAt");

CREATE OR REPLACE FUNCTION set_row_update_metadata()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW."updatedAt" = now();
  NEW."updateCounter" = COALESCE(OLD."updateCounter", 0) + 1;
  RETURN NEW;
END;
$$;

CREATE TRIGGER set_row_update_metadata_user
  BEFORE UPDATE ON "user"
  FOR EACH ROW
  EXECUTE FUNCTION set_row_update_metadata();

CREATE TRIGGER set_row_update_metadata_credit_transaction
  BEFORE UPDATE ON "credit_transaction"
  FOR EACH ROW
  EXECUTE FUNCTION set_row_update_metadata();

CREATE TRIGGER set_row_update_metadata_stripe_webhook_event
  BEFORE UPDATE ON "stripe_webhook_event"
  FOR EACH ROW
  EXECUTE FUNCTION set_row_update_metadata();

CREATE TRIGGER set_row_update_metadata_purchased_item
  BEFORE UPDATE ON "purchased_item"
  FOR EACH ROW
  EXECUTE FUNCTION set_row_update_metadata();

CREATE TRIGGER set_row_update_metadata_team
  BEFORE UPDATE ON "team"
  FOR EACH ROW
  EXECUTE FUNCTION set_row_update_metadata();

CREATE TRIGGER set_row_update_metadata_team_role
  BEFORE UPDATE ON "team_role"
  FOR EACH ROW
  EXECUTE FUNCTION set_row_update_metadata();

CREATE TRIGGER set_row_update_metadata_team_membership
  BEFORE UPDATE ON "team_membership"
  FOR EACH ROW
  EXECUTE FUNCTION set_row_update_metadata();

CREATE TRIGGER set_row_update_metadata_team_invitation
  BEFORE UPDATE ON "team_invitation"
  FOR EACH ROW
  EXECUTE FUNCTION set_row_update_metadata();

CREATE TRIGGER set_row_update_metadata_blog_category
  BEFORE UPDATE ON "blog_category"
  FOR EACH ROW
  EXECUTE FUNCTION set_row_update_metadata();

CREATE TRIGGER set_row_update_metadata_blog
  BEFORE UPDATE ON "blog"
  FOR EACH ROW
  EXECUTE FUNCTION set_row_update_metadata();

CREATE TRIGGER set_row_update_metadata_blog_translation
  BEFORE UPDATE ON "blog_translation"
  FOR EACH ROW
  EXECUTE FUNCTION set_row_update_metadata();

CREATE TRIGGER set_row_update_metadata_blog_tag
  BEFORE UPDATE ON "blog_tag"
  FOR EACH ROW
  EXECUTE FUNCTION set_row_update_metadata();

CREATE TRIGGER set_row_update_metadata_seo_config
  BEFORE UPDATE ON "seo_config"
  FOR EACH ROW
  EXECUTE FUNCTION set_row_update_metadata();

CREATE TRIGGER set_row_update_metadata_email_template
  BEFORE UPDATE ON "email_template"
  FOR EACH ROW
  EXECUTE FUNCTION set_row_update_metadata();

CREATE TRIGGER set_row_update_metadata_agent_conversation
  BEFORE UPDATE ON "agent_conversation"
  FOR EACH ROW
  EXECUTE FUNCTION set_row_update_metadata();

CREATE TRIGGER set_row_update_metadata_agent_message
  BEFORE UPDATE ON "agent_message"
  FOR EACH ROW
  EXECUTE FUNCTION set_row_update_metadata();

COMMIT;
