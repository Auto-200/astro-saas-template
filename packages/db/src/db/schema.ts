// Postgres schema definitions for the Docker version.
import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex
} from "drizzle-orm/pg-core";
import { relations, sql } from "drizzle-orm";
import { type InferSelectModel } from "drizzle-orm";

import { createId } from "@paralleldrive/cuid2";

export const ROLES_ENUM = {
  ADMIN: "admin",
  USER: "user"
} as const;

export const CREDIT_TRANSACTION_TYPE = {
  PURCHASE: "PURCHASE",
  USAGE: "USAGE",
  MONTHLY_REFRESH: "MONTHLY_REFRESH"
} as const;

export const STRIPE_WEBHOOK_EVENT_STATUS = {
  PROCESSING: "processing",
  OK: "ok",
  FAILED: "failed"
} as const;

export const PURCHASABLE_ITEM_TYPE = {
  COMPONENT: "COMPONENT"
} as const;

export const SYSTEM_ROLES_ENUM = {
  OWNER: "owner",
  ADMIN: "admin",
  MEMBER: "member",
  GUEST: "guest"
} as const;

export const TEAM_PERMISSIONS = {
  ACCESS_DASHBOARD: "access_dashboard",
  ACCESS_BILLING: "access_billing",
  INVITE_MEMBERS: "invite_members",
  REMOVE_MEMBERS: "remove_members",
  CHANGE_MEMBER_ROLES: "change_member_roles",
  EDIT_TEAM_SETTINGS: "edit_team_settings",
  DELETE_TEAM: "delete_team",
  CREATE_ROLES: "create_roles",
  EDIT_ROLES: "edit_roles",
  DELETE_ROLES: "delete_roles",
  ASSIGN_ROLES: "assign_roles",
  CREATE_COMPONENTS: "create_components",
  EDIT_COMPONENTS: "edit_components",
  DELETE_COMPONENTS: "delete_components"
} as const;

export const BLOG_STATUS = {
  DRAFT: "draft",
  PUBLISHED: "published",
  ARCHIVED: "archived"
} as const;

const roleEnum = pgEnum("role_enum", Object.values(ROLES_ENUM) as [string, ...string[]]);
const creditTransactionTypeEnum = pgEnum(
  "credit_transaction_type_enum",
  Object.values(CREDIT_TRANSACTION_TYPE) as [string, ...string[]]
);
const stripeWebhookEventStatusEnum = pgEnum(
  "stripe_webhook_event_status_enum",
  Object.values(STRIPE_WEBHOOK_EVENT_STATUS) as [string, ...string[]]
);
const purchasableItemTypeEnum = pgEnum(
  "purchasable_item_type_enum",
  Object.values(PURCHASABLE_ITEM_TYPE) as [string, ...string[]]
);
const blogStatusEnum = pgEnum(
  "blog_status_enum",
  Object.values(BLOG_STATUS) as [string, ...string[]]
);
const organizationTypeEnum = pgEnum("organization_type_enum", ["Organization", "Person"]);
const sitemapChangeFreqEnum = pgEnum("sitemap_change_freq_enum", [
  "always",
  "hourly",
  "daily",
  "weekly",
  "monthly",
  "yearly",
  "never"
]);
const defaultTwitterCardEnum = pgEnum("default_twitter_card_enum", [
  "summary",
  "summary_large_image",
  "app",
  "player"
]);
const agentMessageRoleEnum = pgEnum("agent_message_role_enum", ["user", "assistant", "system"]);

const commonColumns = {
  createdAt: timestamp("createdAt", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  updatedAt: timestamp("updatedAt", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  updateCounter: integer("updateCounter").default(0).notNull()
};

export const userTable = pgTable(
  "user",
  {
    ...commonColumns,
    id: text("id").primaryKey().$defaultFn(() => `usr_${createId()}`),
    firstName: text("firstName", { length: 255 }),
    lastName: text("lastName", { length: 255 }),
    email: text("email", { length: 255 }),
    passwordHash: text("passwordHash"),
    role: roleEnum("role").default(ROLES_ENUM.USER).notNull(),
    emailVerified: timestamp("emailVerified", { withTimezone: true, mode: "date" }),
    signUpIpAddress: text("signUpIpAddress", { length: 100 }),
    googleAccountId: text("googleAccountId", { length: 255 }),
    avatar: text("avatar", { length: 600 }),
    currentCredits: integer("currentCredits").default(0).notNull(),
    lastCreditRefreshAt: timestamp("lastCreditRefreshAt", { withTimezone: true, mode: "date" }),
    preferredLocale: text("preferredLocale", { length: 10 }).default("en").notNull()
  },
  (table) => ({
    emailUnique: uniqueIndex("user_email_unique").on(table.email),
    emailIdx: index("email_idx").on(table.email),
    googleAccountIdIdx: index("google_account_id_idx").on(table.googleAccountId),
    roleIdx: index("role_idx").on(table.role)
  })
);

export const cacheTagTable = pgTable(
  "tags",
  {
    tag: text("tag").notNull(),
    path: text("path").notNull()
  },
  (table) => ({
    tagPathUnique: uniqueIndex("tags_tag_path_unique").on(table.tag, table.path)
  })
);

export const revalidationTable = pgTable(
  "revalidations",
  {
    tag: text("tag").notNull(),
    revalidatedAt: timestamp("revalidatedAt", { withTimezone: true, mode: "date" }).notNull()
  },
  (table) => ({
    tagUnique: uniqueIndex("revalidations_tag_unique").on(table.tag)
  })
);

export const creditTransactionTable = pgTable(
  "credit_transaction",
  {
    ...commonColumns,
    id: text("id").primaryKey().$defaultFn(() => `ctxn_${createId()}`),
    userId: text("userId").notNull().references(() => userTable.id),
    amount: integer("amount").notNull(),
    remainingAmount: integer("remainingAmount").default(0).notNull(),
    type: creditTransactionTypeEnum("type").notNull(),
    description: text("description", { length: 255 }).notNull(),
    expirationDate: timestamp("expirationDate", { withTimezone: true, mode: "date" }),
    expirationDateProcessedAt: timestamp("expirationDateProcessedAt", { withTimezone: true, mode: "date" }),
    paymentIntentId: text("paymentIntentId", { length: 255 })
  },
  (table) => ({
    userIdIdx: index("credit_transaction_user_id_idx").on(table.userId),
    typeIdx: index("credit_transaction_type_idx").on(table.type),
    createdAtIdx: index("credit_transaction_created_at_idx").on(table.createdAt),
    expirationDateIdx: index("credit_transaction_expiration_date_idx").on(table.expirationDate),
    paymentIntentIdIdx: index("credit_transaction_payment_intent_id_idx").on(table.paymentIntentId)
  })
);

export const stripeWebhookEventTable = pgTable(
  "stripe_webhook_event",
  {
    ...commonColumns,
    id: text("id").primaryKey().$defaultFn(() => `swev_${createId()}`),
    stripeEventId: text("stripeEventId", { length: 255 }).notNull(),
    type: text("type", { length: 255 }).notNull(),
    status: stripeWebhookEventStatusEnum("status").notNull(),
    processedAt: timestamp("processedAt", { withTimezone: true, mode: "date" }),
    lastError: text("lastError", { length: 2000 })
  },
  (table) => ({
    stripeEventIdUnique: uniqueIndex("stripe_webhook_event_stripe_event_id_unique").on(table.stripeEventId),
    stripeEventIdIdx: index("stripe_webhook_event_stripe_event_id_idx").on(table.stripeEventId),
    typeIdx: index("stripe_webhook_event_type_idx").on(table.type),
    statusIdx: index("stripe_webhook_event_status_idx").on(table.status),
    createdAtIdx: index("stripe_webhook_event_created_at_idx").on(table.createdAt)
  })
);

export const purchasedItemsTable = pgTable(
  "purchased_item",
  {
    ...commonColumns,
    id: text("id").primaryKey().$defaultFn(() => `pitem_${createId()}`),
    userId: text("userId").notNull().references(() => userTable.id),
    itemType: purchasableItemTypeEnum("itemType").notNull(),
    itemId: text("itemId").notNull(),
    purchasedAt: timestamp("purchasedAt", { withTimezone: true, mode: "date" }).defaultNow().notNull()
  },
  (table) => ({
    userIdIdx: index("purchased_item_user_id_idx").on(table.userId),
    itemTypeIdx: index("purchased_item_type_idx").on(table.itemType),
    userItemIdx: index("purchased_item_user_item_idx").on(table.userId, table.itemType, table.itemId)
  })
);

export const teamTable = pgTable("team", {
  ...commonColumns,
  id: text("id").primaryKey().$defaultFn(() => `team_${createId()}`),
  name: text("name", { length: 255 }).notNull(),
  description: text("description", { length: 1000 }),
  avatarUrl: text("avatarUrl", { length: 600 }),
  settings: jsonb("settings"),
  billingEmail: text("billingEmail", { length: 255 }),
  planId: text("planId", { length: 100 }),
  planExpiresAt: timestamp("planExpiresAt", { withTimezone: true, mode: "date" }),
  creditBalance: integer("creditBalance").default(0).notNull()
});

export const teamRoleTable = pgTable(
  "team_role",
  {
    ...commonColumns,
    id: text("id").primaryKey().$defaultFn(() => `trole_${createId()}`),
    teamId: text("teamId").notNull().references(() => teamTable.id),
    name: text("name", { length: 255 }).notNull(),
    description: text("description", { length: 1000 }),
    permissions: jsonb("permissions").notNull().$type<string[]>(),
    metadata: jsonb("metadata"),
    isEditable: boolean("isEditable").default(true).notNull()
  },
  (table) => ({
    teamIdIdx: index("team_role_team_id_idx").on(table.teamId),
    nameUniqueIdx: uniqueIndex("team_role_name_unique_idx").on(table.teamId, table.name)
  })
);

export const teamMembershipTable = pgTable(
  "team_membership",
  {
    ...commonColumns,
    id: text("id").primaryKey().$defaultFn(() => `tmem_${createId()}`),
    teamId: text("teamId").notNull().references(() => teamTable.id),
    userId: text("userId").notNull().references(() => userTable.id),
    roleId: text("roleId").notNull(),
    isSystemRole: boolean("isSystemRole").default(true).notNull(),
    invitedBy: text("invitedBy").references(() => userTable.id),
    invitedAt: timestamp("invitedAt", { withTimezone: true, mode: "date" }),
    joinedAt: timestamp("joinedAt", { withTimezone: true, mode: "date" }),
    expiresAt: timestamp("expiresAt", { withTimezone: true, mode: "date" }),
    isActive: boolean("isActive").default(true).notNull()
  },
  (table) => ({
    teamIdIdx: index("team_membership_team_id_idx").on(table.teamId),
    userIdIdx: index("team_membership_user_id_idx").on(table.userId),
    uniqueIdx: uniqueIndex("team_membership_unique_idx").on(table.teamId, table.userId)
  })
);

export const teamInvitationTable = pgTable(
  "team_invitation",
  {
    ...commonColumns,
    id: text("id").primaryKey().$defaultFn(() => `tinv_${createId()}`),
    teamId: text("teamId").notNull().references(() => teamTable.id),
    email: text("email", { length: 255 }).notNull(),
    roleId: text("roleId").notNull(),
    isSystemRole: boolean("isSystemRole").default(true).notNull(),
    token: text("token", { length: 255 }).notNull(),
    invitedBy: text("invitedBy").notNull().references(() => userTable.id),
    expiresAt: timestamp("expiresAt", { withTimezone: true, mode: "date" }).notNull(),
    acceptedAt: timestamp("acceptedAt", { withTimezone: true, mode: "date" }),
    acceptedBy: text("acceptedBy").references(() => userTable.id)
  },
  (table) => ({
    tokenUnique: uniqueIndex("team_invitation_token_unique").on(table.token),
    teamIdIdx: index("team_invitation_team_id_idx").on(table.teamId),
    emailIdx: index("team_invitation_email_idx").on(table.email),
    tokenIdx: index("team_invitation_token_idx").on(table.token)
  })
);

export const blogCategoryTable = pgTable(
  "blog_category",
  {
    ...commonColumns,
    id: text("id").primaryKey().$defaultFn(() => `bcat_${createId()}`),
    slug: text("slug", { length: 255 }).notNull(),
    names: jsonb("names").notNull().$type<Record<string, string>>(),
    parentId: text("parentId").references(() => blogCategoryTable.id),
    order: integer("order").default(0).notNull()
  },
  (table) => ({
    slugUnique: uniqueIndex("blog_category_slug_unique").on(table.slug),
    slugIdx: index("blog_category_slug_idx").on(table.slug),
    parentIdx: index("blog_category_parent_idx").on(table.parentId)
  })
);

export const blogTable = pgTable(
  "blog",
  {
    ...commonColumns,
    id: text("id").primaryKey().$defaultFn(() => `blog_${createId()}`),
    slug: text("slug", { length: 255 }).notNull(),
    authorUserId: text("authorUserId").notNull().references(() => userTable.id),
    status: blogStatusEnum("status").default(BLOG_STATUS.DRAFT).notNull(),
    publishedAt: timestamp("publishedAt", { withTimezone: true, mode: "date" }),
    r2PathPrefix: text("r2PathPrefix", { length: 500 }).notNull(),
    availableLanguages: jsonb("availableLanguages").notNull().$type<string[]>(),
    defaultLanguage: text("defaultLanguage", { length: 10 }).default("en").notNull(),
    featuredImage: text("featuredImage", { length: 600 }),
    adminNote: text("adminNote", { length: 500 }),
    viewCount: integer("viewCount").default(0).notNull(),
    categoryId: text("categoryId").references(() => blogCategoryTable.id)
  },
  (table) => ({
    slugUnique: uniqueIndex("blog_slug_unique").on(table.slug),
    slugIdx: index("blog_slug_idx").on(table.slug),
    statusIdx: index("blog_status_idx").on(table.status),
    authorIdx: index("blog_author_idx").on(table.authorUserId),
    publishedAtIdx: index("blog_published_at_idx").on(table.publishedAt),
    categoryIdx: index("blog_category_idx").on(table.categoryId)
  })
);

export const blogTranslationTable = pgTable(
  "blog_translation",
  {
    ...commonColumns,
    id: text("id").primaryKey().$defaultFn(() => `btrans_${createId()}`),
    blogId: text("blogId").notNull().references(() => blogTable.id, { onDelete: "cascade" }),
    language: text("language", { length: 10 }).notNull(),
    title: text("title", { length: 500 }).notNull(),
    excerpt: text("excerpt", { length: 1000 }),
    metaTitle: text("metaTitle", { length: 255 }),
    metaDescription: text("metaDescription", { length: 500 }),
    keywords: text("keywords", { length: 500 }),
    r2FilePath: text("r2FilePath", { length: 600 }).notNull(),
    contentHash: text("contentHash", { length: 64 })
  },
  (table) => ({
    blogIdIdx: index("blog_translation_blog_id_idx").on(table.blogId),
    languageIdx: index("blog_translation_language_idx").on(table.language),
    uniqueIdx: uniqueIndex("blog_translation_unique_idx").on(table.blogId, table.language)
  })
);

export const blogTagTable = pgTable(
  "blog_tag",
  {
    ...commonColumns,
    id: text("id").primaryKey().$defaultFn(() => `btag_${createId()}`),
    slug: text("slug", { length: 255 }).notNull(),
    names: jsonb("names").notNull().$type<Record<string, string>>()
  },
  (table) => ({
    slugUnique: uniqueIndex("blog_tag_slug_unique").on(table.slug),
    slugIdx: index("blog_tag_slug_idx").on(table.slug)
  })
);

export const blogTagRelationTable = pgTable(
  "blog_tag_relation",
  {
    id: text("id").primaryKey().$defaultFn(() => `btagrel_${createId()}`),
    blogId: text("blogId").notNull().references(() => blogTable.id, { onDelete: "cascade" }),
    tagId: text("tagId").notNull().references(() => blogTagTable.id, { onDelete: "cascade" }),
    createdAt: timestamp("createdAt", { withTimezone: true, mode: "date" }).defaultNow().notNull()
  },
  (table) => ({
    blogIdx: index("blog_tag_relation_blog_idx").on(table.blogId),
    tagIdx: index("blog_tag_relation_tag_idx").on(table.tagId),
    uniqueIdx: uniqueIndex("blog_tag_relation_unique_idx").on(table.blogId, table.tagId)
  })
);

export const seoConfigTable = pgTable("seo_config", {
  ...commonColumns,
  id: text("id").primaryKey().$defaultFn(() => `seo_${createId()}`),
  siteName: text("siteName", { length: 100 }),
  siteDescription: text("siteDescription", { length: 500 }),
  siteUrl: text("siteUrl", { length: 255 }),
  defaultLanguage: text("defaultLanguage", { length: 10 }).default("en"),
  organizationType: organizationTypeEnum("organizationType").default("Organization"),
  organizationName: text("organizationName", { length: 100 }),
  organizationLogo: text("organizationLogo", { length: 600 }),
  organizationDescription: text("organizationDescription", { length: 500 }),
  contactEmail: text("contactEmail", { length: 255 }),
  socialLinks: jsonb("socialLinks").$type<{
    twitter?: string;
    facebook?: string;
    linkedin?: string;
    github?: string;
    youtube?: string;
  }>(),
  robotsAllowPaths: jsonb("robotsAllowPaths")
    .$type<string[]>()
    .default(sql`'[]'::jsonb`),
  robotsDisallowPaths: jsonb("robotsDisallowPaths")
    .$type<string[]>()
    .default(sql`'["/admin/", "/dashboard/", "/api/"]'::jsonb`),
  robotsCustomRules: text("robotsCustomRules", { length: 2000 }),
  sitemapIncludePaths: jsonb("sitemapIncludePaths")
    .$type<string[]>()
    .default(sql`'["/"]'::jsonb`),
  sitemapExcludePaths: jsonb("sitemapExcludePaths")
    .$type<string[]>()
    .default(sql`'[]'::jsonb`),
  sitemapChangeFreq: sitemapChangeFreqEnum("sitemapChangeFreq").default("weekly"),
  sitemapPriority: real("sitemapPriority").default(0.5),
  googleAnalyticsId: text("googleAnalyticsId", { length: 50 }),
  googleSiteVerification: text("googleSiteVerification", { length: 100 }),
  bingSiteVerification: text("bingSiteVerification", { length: 100 }),
  defaultOgImage: text("defaultOgImage", { length: 600 }),
  defaultTwitterCard: defaultTwitterCardEnum("defaultTwitterCard").default("summary_large_image"),
  defaultKeywords: text("defaultKeywords", { length: 500 }),
  enableStructuredData: boolean("enableStructuredData").default(true),
  enableBreadcrumbs: boolean("enableBreadcrumbs").default(true),
  enableAuthorSchema: boolean("enableAuthorSchema").default(true)
});

export const emailTemplateTable = pgTable(
  "email_template",
  {
    ...commonColumns,
    id: text("id").primaryKey().$defaultFn(() => `emtmpl_${createId()}`),
    key: text("key", { length: 64 }).notNull(),
    locale: text("locale", { length: 10 }).notNull(),
    subject: text("subject", { length: 255 }).notNull(),
    html: text("html").notNull(),
    updatedByUserId: text("updatedByUserId").references(() => userTable.id, { onDelete: "set null" })
  },
  (table) => ({
    keyIdx: index("email_template_key_idx").on(table.key),
    localeIdx: index("email_template_locale_idx").on(table.locale),
    keyLocaleUnique: uniqueIndex("email_template_key_locale_unique_idx").on(table.key, table.locale)
  })
);

export const wsSessionTicketTable = pgTable(
  "ws_session_ticket",
  {
    sessionId: text("sessionId").primaryKey().notNull(),
    userId: text("userId").notNull(),
    createdAt: timestamp("createdAt", { withTimezone: true, mode: "date" }).notNull(),
    expiresAt: timestamp("expiresAt", { withTimezone: true, mode: "date" }).notNull()
  },
  (table) => ({
    userIdIdx: index("ws_session_ticket_user_id_idx").on(table.userId),
    expiresAtIdx: index("ws_session_ticket_expires_at_idx").on(table.expiresAt)
  })
);

export const agentConversationTable = pgTable(
  "agent_conversation",
  {
    ...commonColumns,
    id: text("id").primaryKey().$defaultFn(() => `conv_${createId()}`),
    userId: text("userId").notNull().references(() => userTable.id, { onDelete: "cascade" }),
    title: text("title", { length: 255 }).notNull(),
    durableObjectId: text("durableObjectId", { length: 255 }).notNull()
  },
  (table) => ({
    userIdIdx: index("agent_conversation_user_id_idx").on(table.userId),
    createdAtIdx: index("agent_conversation_created_at_idx").on(table.createdAt)
  })
);

export const agentMessageTable = pgTable(
  "agent_message",
  {
    ...commonColumns,
    id: text("id").primaryKey().$defaultFn(() => `msg_${createId()}`),
    conversationId: text("conversationId").notNull().references(() => agentConversationTable.id, { onDelete: "cascade" }),
    role: agentMessageRoleEnum("role").notNull(),
    content: text("content").notNull(),
    parts: jsonb("parts").notNull().$type<Array<{ type: string; text?: string; [key: string]: unknown }>>(),
    toolCalls: jsonb("toolCalls"),
    toolResults: jsonb("toolResults")
  },
  (table) => ({
    conversationIdIdx: index("agent_message_conversation_id_idx").on(table.conversationId),
    createdAtIdx: index("agent_message_created_at_idx").on(table.createdAt)
  })
);

export const teamRelations = relations(teamTable, ({ many }) => ({
  memberships: many(teamMembershipTable),
  invitations: many(teamInvitationTable),
  roles: many(teamRoleTable)
}));

export const teamRoleRelations = relations(teamRoleTable, ({ one }) => ({
  team: one(teamTable, {
    fields: [teamRoleTable.teamId],
    references: [teamTable.id]
  })
}));

export const teamMembershipRelations = relations(teamMembershipTable, ({ one }) => ({
  team: one(teamTable, {
    fields: [teamMembershipTable.teamId],
    references: [teamTable.id]
  }),
  user: one(userTable, {
    fields: [teamMembershipTable.userId],
    references: [userTable.id]
  }),
  invitedByUser: one(userTable, {
    fields: [teamMembershipTable.invitedBy],
    references: [userTable.id]
  })
}));

export const teamInvitationRelations = relations(teamInvitationTable, ({ one }) => ({
  team: one(teamTable, {
    fields: [teamInvitationTable.teamId],
    references: [teamTable.id]
  }),
  invitedByUser: one(userTable, {
    fields: [teamInvitationTable.invitedBy],
    references: [userTable.id]
  }),
  acceptedByUser: one(userTable, {
    fields: [teamInvitationTable.acceptedBy],
    references: [userTable.id]
  })
}));

export const creditTransactionRelations = relations(creditTransactionTable, ({ one }) => ({
  user: one(userTable, {
    fields: [creditTransactionTable.userId],
    references: [userTable.id]
  })
}));

export const purchasedItemsRelations = relations(purchasedItemsTable, ({ one }) => ({
  user: one(userTable, {
    fields: [purchasedItemsTable.userId],
    references: [userTable.id]
  })
}));

export const userRelations = relations(userTable, ({ many }) => ({
  creditTransactions: many(creditTransactionTable),
  purchasedItems: many(purchasedItemsTable),
  teamMemberships: many(teamMembershipTable)
}));

export const blogRelations = relations(blogTable, ({ one, many }) => ({
  author: one(userTable, {
    fields: [blogTable.authorUserId],
    references: [userTable.id]
  }),
  category: one(blogCategoryTable, {
    fields: [blogTable.categoryId],
    references: [blogCategoryTable.id]
  }),
  translations: many(blogTranslationTable),
  tagRelations: many(blogTagRelationTable)
}));

export const blogTranslationRelations = relations(blogTranslationTable, ({ one }) => ({
  blog: one(blogTable, {
    fields: [blogTranslationTable.blogId],
    references: [blogTable.id]
  })
}));

export const blogCategoryRelations = relations(blogCategoryTable, ({ one, many }) => ({
  parent: one(blogCategoryTable, {
    fields: [blogCategoryTable.parentId],
    references: [blogCategoryTable.id],
    relationName: "children"
  }),
  children: many(blogCategoryTable, {
    relationName: "children"
  }),
  blogs: many(blogTable)
}));

export const blogTagRelations = relations(blogTagTable, ({ many }) => ({
  blogRelations: many(blogTagRelationTable)
}));

export const blogTagRelationRelations = relations(blogTagRelationTable, ({ one }) => ({
  blog: one(blogTable, {
    fields: [blogTagRelationTable.blogId],
    references: [blogTable.id]
  }),
  tag: one(blogTagTable, {
    fields: [blogTagRelationTable.tagId],
    references: [blogTagTable.id]
  })
}));

export const agentConversationRelations = relations(agentConversationTable, ({ one, many }) => ({
  user: one(userTable, {
    fields: [agentConversationTable.userId],
    references: [userTable.id]
  }),
  messages: many(agentMessageTable)
}));

export const agentMessageRelations = relations(agentMessageTable, ({ one }) => ({
  conversation: one(agentConversationTable, {
    fields: [agentMessageTable.conversationId],
    references: [agentConversationTable.id]
  })
}));

export type User = InferSelectModel<typeof userTable>;
export type CreditTransaction = InferSelectModel<typeof creditTransactionTable>;
export type PurchasedItem = InferSelectModel<typeof purchasedItemsTable>;
export type Team = InferSelectModel<typeof teamTable>;
export type TeamMembership = InferSelectModel<typeof teamMembershipTable>;
export type TeamRole = InferSelectModel<typeof teamRoleTable>;
export type TeamInvitation = InferSelectModel<typeof teamInvitationTable>;
export type Blog = InferSelectModel<typeof blogTable>;
export type BlogTranslation = InferSelectModel<typeof blogTranslationTable>;
export type BlogCategory = InferSelectModel<typeof blogCategoryTable>;
export type BlogTag = InferSelectModel<typeof blogTagTable>;
export type SeoConfig = InferSelectModel<typeof seoConfigTable>;
export type EmailTemplate = InferSelectModel<typeof emailTemplateTable>;
export type WsSessionTicket = InferSelectModel<typeof wsSessionTicketTable>;
export type BlogTagRelation = InferSelectModel<typeof blogTagRelationTable>;
export type AgentConversation = InferSelectModel<typeof agentConversationTable>;
export type AgentMessage = InferSelectModel<typeof agentMessageTable>;
