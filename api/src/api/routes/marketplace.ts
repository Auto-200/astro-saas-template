import { Hono } from "hono";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { createDB, purchasedItemsTable, PURCHASABLE_ITEM_TYPE } from "@pkg/db";

import type { Env } from "../../env";
import { DISABLE_CREDIT_BILLING_SYSTEM } from "../consts";
import { requireSession } from "../lib/require-session";
import { consumeCredits, getUserPurchasedItems } from "../lib/credits";

export const marketplaceApi = new Hono<{ Bindings: Env }>();

type MarketplaceItem = {
  itemType: (typeof PURCHASABLE_ITEM_TYPE)[keyof typeof PURCHASABLE_ITEM_TYPE];
  itemId: string;
  name: string;
  description: string;
  credits: number;
};

// This marketplace is a demo feature (mirrors reference project behavior).
const CATALOG: MarketplaceItem[] = [
  {
    itemType: PURCHASABLE_ITEM_TYPE.COMPONENT,
    itemId: "team-switcher",
    name: "Team Switcher",
    description: "A dropdown menu for switching between teams",
    credits: 4,
  },
  {
    itemType: PURCHASABLE_ITEM_TYPE.COMPONENT,
    itemId: "theme-switch",
    name: "Theme Switch",
    description: "A theme switcher with system / light / dark mode",
    credits: 4,
  },
  {
    itemType: PURCHASABLE_ITEM_TYPE.COMPONENT,
    itemId: "separator-with-text",
    name: "Separator With Text",
    description: "A clean separator component with centered text",
    credits: 3,
  },
  {
    itemType: PURCHASABLE_ITEM_TYPE.COMPONENT,
    itemId: "nav-user",
    name: "User Navigation Dropdown",
    description: "A user dropdown menu with avatar and actions",
    credits: 10,
  },
  {
    itemType: PURCHASABLE_ITEM_TYPE.COMPONENT,
    itemId: "page-header",
    name: "Page Header",
    description: "A page header with breadcrumbs",
    credits: 12,
  },
  {
    itemType: PURCHASABLE_ITEM_TYPE.COMPONENT,
    itemId: "button",
    name: "Button",
    description: "A styled button component",
    credits: 8,
  },
];

function findItem(input: { itemType: MarketplaceItem["itemType"]; itemId: string }) {
  return CATALOG.find((item) => item.itemType === input.itemType && item.itemId === input.itemId);
}

marketplaceApi.get("/api/marketplace/items", async (c) => {
  if (DISABLE_CREDIT_BILLING_SYSTEM) return c.json({ error: "Marketplace is disabled" }, 400);

  const session = await requireSession(c);
  const purchased = await getUserPurchasedItems({ env: c.env, userId: session.user.id });

  return c.json({
    items: CATALOG.map((item) => ({
      ...item,
      purchased: purchased.has(`${item.itemType}:${item.itemId}`),
    })),
  });
});

const purchaseSchema = z.object({
  itemType: z.enum([PURCHASABLE_ITEM_TYPE.COMPONENT]),
  itemId: z.string().min(1),
});

marketplaceApi.post("/api/marketplace/purchase", async (c) => {
  if (DISABLE_CREDIT_BILLING_SYSTEM) return c.json({ error: "Marketplace is disabled" }, 400);
  if (!c.env.DB) return c.json({ error: "DB not configured" }, 500);

  const session = await requireSession(c);
  const body = await c.req.json().catch(() => null);
  const parsed = purchaseSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "Invalid input" }, 400);

  const item = findItem(parsed.data);
  if (!item) return c.json({ error: "Item not found" }, 404);

  const db = createDB({ DB: c.env.DB });

  const existing = await db.query.purchasedItemsTable.findFirst({
    where: and(
      eq(purchasedItemsTable.userId, session.user.id),
      eq(purchasedItemsTable.itemType, parsed.data.itemType),
      eq(purchasedItemsTable.itemId, parsed.data.itemId)
    ),
    columns: { id: true },
  });
  if (existing) return c.json({ error: "You already own this item" }, 409);

  try {
    await consumeCredits({
      env: c.env,
      userId: session.user.id,
      amount: item.credits,
      description: `Purchased ${item.itemType.toLowerCase()}: ${item.name}`,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Insufficient credits";
    return c.json({ error: message }, message.toLowerCase().includes("insufficient") ? 402 : 400);
  }

  await db.insert(purchasedItemsTable).values({
    userId: session.user.id,
    itemType: item.itemType,
    itemId: item.itemId,
    purchasedAt: new Date(),
  });

  return c.json({ ok: true });
});

