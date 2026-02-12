import { Hono } from "hono";
import { z } from "zod";
import ms from "ms";
import { createId } from "@paralleldrive/cuid2";
import Stripe from "stripe";
import { CREDIT_TRANSACTION_TYPE } from "@pkg/db";

import type { Env } from "../../env";
import { CREDITS_EXPIRATION_YEARS, DISABLE_CREDIT_BILLING_SYSTEM, MAX_TRANSACTIONS_PER_PAGE } from "../consts";
import { getCreditPackage, getCreditTransactions } from "../lib/credits";
import { requireSession } from "../lib/require-session";
import { getStripe } from "../lib/stripe";
import { updateAllSessionsOfUser } from "../lib/session";
import { checkRateLimit } from "../lib/rate-limit";

export const billingApi = new Hono<{ Bindings: Env }>();

function getStripeOrConfigError(c: { env: Env; json: (body: any, status?: number) => Response }) {
  try {
    return getStripe(c.env);
  } catch (e) {
    const message = e instanceof Error ? e.message : "Stripe is not configured";
    return c.json(
      {
        error: `${message}. Please set STRIPE_SECRET_KEY (and STRIPE_PUBLISHABLE_KEY) in your dev vars.`,
      },
      500
    );
  }
}

function requireVerifiedEmail(session: Awaited<ReturnType<typeof requireSession>>) {
  if (!session.user.emailVerified) {
    return new Response(JSON.stringify({ error: "Please verify your email first" }), {
      status: 403,
      headers: { "content-type": "application/json" },
    });
  }
  return null;
}

const createIntentSchema = z.object({ packageId: z.string().min(1) });

billingApi.post("/api/billing/create-intent", async (c) => {
  if (DISABLE_CREDIT_BILLING_SYSTEM) return c.json({ error: "Credit billing system is disabled" }, 400);
  const rl = await checkRateLimit({ env: c.env, request: c.req.raw, key: "billing:create-intent", limit: 10, windowSeconds: 60 });
  if (!rl.ok) {
    return new Response(JSON.stringify({ error: "Too many requests" }), {
      status: 429,
      headers: { "content-type": "application/json", "retry-after": String(rl.retryAfterSeconds) },
    });
  }
  const session = await requireSession(c);
  const verifiedError = requireVerifiedEmail(session);
  if (verifiedError) return verifiedError;

  const body = await c.req.json().catch(() => null);
  const parsed = createIntentSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "Invalid input" }, 400);

  const creditPackage = getCreditPackage(parsed.data.packageId);
  if (!creditPackage) return c.json({ error: "Invalid package" }, 400);

  const stripeOrError = getStripeOrConfigError(c);
  if (stripeOrError instanceof Response) return stripeOrError;
  const stripe = stripeOrError;
  let paymentIntent: Stripe.PaymentIntent;
  try {
    paymentIntent = await stripe.paymentIntents.create({
      amount: creditPackage.price * 100,
      currency: "usd",
      automatic_payment_methods: { enabled: true, allow_redirects: "never" },
      metadata: {
        userId: session.user.id,
        packageId: creditPackage.id,
        credits: creditPackage.credits.toString(),
      },
    });
  } catch (e) {
    const message =
      e instanceof Stripe.errors.StripeError
        ? e.message
        : e instanceof Error
          ? e.message
          : "Failed to create payment intent";
    return c.json({ error: message }, 502);
  }

  return c.json({ clientSecret: paymentIntent.client_secret });
});

const confirmSchema = z.object({
  packageId: z.string().min(1),
  paymentIntentId: z.string().min(1),
});

const reconcileSchema = z.object({
  lookbackDays: z.number().int().min(1).max(365).optional(),
});

billingApi.post("/api/admin/stripe/reconcile", async (c) => {
  if (DISABLE_CREDIT_BILLING_SYSTEM) return c.json({ error: "Credit billing system is disabled" }, 400);
  if (!c.env.DB) return c.json({ error: "DB not configured" }, 500);

  const rl = await checkRateLimit({ env: c.env, request: c.req.raw, key: "billing:stripe-reconcile", limit: 2, windowSeconds: 60 });
  if (!rl.ok) {
    return new Response(JSON.stringify({ error: "Too many requests" }), {
      status: 429,
      headers: { "content-type": "application/json", "retry-after": String(rl.retryAfterSeconds) },
    });
  }

  const session = await requireSession(c);
  const verifiedError = requireVerifiedEmail(session);
  if (verifiedError) return verifiedError;
  if (session.user.role !== "admin") return c.json({ error: "Forbidden" }, 403);

  const stripeOrError = getStripeOrConfigError(c);
  if (stripeOrError instanceof Response) return stripeOrError;
  const stripe = stripeOrError;

  const body = await c.req.json().catch(() => null);
  const parsed = reconcileSchema.safeParse(body ?? {});
  if (!parsed.success) return c.json({ error: "Invalid input" }, 400);

  const lookbackDays = parsed.data.lookbackDays ?? 30;
  const createdGte = Math.floor((Date.now() - lookbackDays * 24 * 60 * 60 * 1000) / 1000);

  let scanned = 0;
  let created = 0;
  let skipped = 0;
  let errors = 0;

  const userIdsToRefresh = new Set<string>();

  let startingAfter: string | undefined;
  for (let page = 0; page < 50; page += 1) {
    const list = await stripe.paymentIntents
      .list({
        limit: 100,
        created: { gte: createdGte },
        ...(startingAfter ? { starting_after: startingAfter } : {}),
      })
      .catch((e) => {
        const message = e instanceof Stripe.errors.StripeError ? e.message : e instanceof Error ? e.message : "Stripe list failed";
        throw new Error(message);
      });

    if (!list.data.length) break;

    for (const intent of list.data) {
      scanned += 1;
      if (intent.status !== "succeeded") continue;

      const userId = intent.metadata?.userId;
      const creditsStr = intent.metadata?.credits;
      const credits = creditsStr ? Number.parseInt(creditsStr, 10) : NaN;
      if (!userId || !Number.isFinite(credits) || credits <= 0) {
        skipped += 1;
        continue;
      }

      const expirationDate = new Date(Date.now() + ms(`${CREDITS_EXPIRATION_YEARS} years`));
      const now = new Date();
      const transactionId = `ctxn_${createId()}`;

      try {
        const insertResult = await c.env.DB.prepare(
          `INSERT INTO credit_transaction ("id", "createdAt", "updatedAt", "updateCounter", "userId", "amount", "remainingAmount", "type", "description", "expirationDate", "expirationDateProcessedAt", "paymentIntentId")
           SELECT ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, NULL, ?
           WHERE NOT EXISTS (
             SELECT 1 FROM credit_transaction WHERE "paymentIntentId" = ? AND "type" = ?
           )
           RETURNING "id"`
        )
          .bind(
            transactionId,
            now,
            now,
            userId,
            credits,
            credits,
            CREDIT_TRANSACTION_TYPE.PURCHASE,
            `Purchased ${credits} credits`,
            expirationDate.getTime(),
            intent.id,
            intent.id,
            CREDIT_TRANSACTION_TYPE.PURCHASE
          )
          .all();

        const inserted = (insertResult.results as Array<{ id: string }> | undefined)?.[0]?.id;
        if (inserted) {
          created += 1;
          userIdsToRefresh.add(userId);
          await c.env.DB
            .prepare(`UPDATE "user" SET "currentCredits" = "currentCredits" + ? WHERE "id" = ?`)
            .bind(credits, userId)
            .run();
        } else {
          skipped += 1;
        }
      } catch (e) {
        errors += 1;
      }
    }

    startingAfter = list.data[list.data.length - 1]?.id;
    if (!list.has_more) break;
  }

  for (const userId of userIdsToRefresh) {
    await updateAllSessionsOfUser({ env: c.env, userId }).catch(() => {});
  }

  return c.json({ ok: true, scanned, created, skipped, errors, lookbackDays });
});

billingApi.post("/api/billing/confirm", async (c) => {
  if (DISABLE_CREDIT_BILLING_SYSTEM) return c.json({ error: "Credit billing system is disabled" }, 400);
  if (!c.env.DB) return c.json({ error: "DB not configured" }, 500);
  const rl = await checkRateLimit({ env: c.env, request: c.req.raw, key: "billing:confirm", limit: 10, windowSeconds: 60 });
  if (!rl.ok) {
    return new Response(JSON.stringify({ error: "Too many requests" }), {
      status: 429,
      headers: { "content-type": "application/json", "retry-after": String(rl.retryAfterSeconds) },
    });
  }

  const session = await requireSession(c);
  const verifiedError = requireVerifiedEmail(session);
  if (verifiedError) return verifiedError;

  const body = await c.req.json().catch(() => null);
  const parsed = confirmSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "Invalid input" }, 400);

  const creditPackage = getCreditPackage(parsed.data.packageId);
  if (!creditPackage) return c.json({ error: "Invalid package" }, 400);

  const stripeOrError = getStripeOrConfigError(c);
  if (stripeOrError instanceof Response) return stripeOrError;
  const stripe = stripeOrError;
  let paymentIntent: Stripe.PaymentIntent;
  try {
    paymentIntent = await stripe.paymentIntents.retrieve(parsed.data.paymentIntentId);
  } catch (e) {
    const message =
      e instanceof Stripe.errors.StripeError
        ? e.message
        : e instanceof Error
          ? e.message
          : "Failed to retrieve payment intent";
    return c.json({ error: message }, 502);
  }
  if (paymentIntent.status !== "succeeded") return c.json({ error: "Payment not completed" }, 400);

  if (
    paymentIntent.metadata.userId !== session.user.id ||
    paymentIntent.metadata.packageId !== parsed.data.packageId ||
    parseInt(paymentIntent.metadata.credits) !== creditPackage.credits
  ) {
    return c.json({ error: "Invalid payment intent" }, 400);
  }

  // Credits are granted by Stripe webhook only (source of truth).
  // This endpoint just validates payment status and returns whether the webhook has already credited the user.
  const credited = await c.env.DB.prepare(
    `SELECT 1 FROM credit_transaction WHERE "paymentIntentId" = ? AND "type" = ? LIMIT 1`
  )
    .bind(paymentIntent.id, CREDIT_TRANSACTION_TYPE.PURCHASE)
    .first()
    .then((row) => !!row)
    .catch(() => false);

  return c.json({ ok: true, credited });
});

billingApi.get("/api/billing/transactions", async (c) => {
  const session = await requireSession(c);
  const verifiedError = requireVerifiedEmail(session);
  if (verifiedError) return verifiedError;

  const page = Math.max(1, Number(c.req.query("page") ?? "1"));
  const limit = Math.min(MAX_TRANSACTIONS_PER_PAGE, Math.max(1, Number(c.req.query("limit") ?? `${MAX_TRANSACTIONS_PER_PAGE}`)));

  const result = await getCreditTransactions({ env: c.env, userId: session.user.id, page, limit });
  return c.json(result);
});

// Stripe webhook (required)
billingApi.post("/api/stripe/webhook", async (c) => {
  if (!c.env.DB) return c.json({ error: "DB not configured" }, 500);

  const secret = c.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return c.json({ error: "Missing STRIPE_WEBHOOK_SECRET" }, 500);

  const signature = c.req.header("stripe-signature");
  if (!signature) return c.json({ error: "Missing stripe-signature" }, 400);

  const stripeOrError = getStripeOrConfigError(c);
  if (stripeOrError instanceof Response) return stripeOrError;
  const stripe = stripeOrError;
  const rawBody = await c.req.raw.arrayBuffer();

  let event: Stripe.Event;
  try {
    // In Workers, Stripe uses WebCrypto under the hood which is async-only.
    event = await stripe.webhooks.constructEventAsync(Buffer.from(rawBody), signature, secret);
  } catch (error) {
    console.error("[stripe] webhook signature verification failed:", error);
    return c.json({ error: "Invalid signature" }, 400);
  }

  const now = new Date();
  const eventId = event.id;
  const eventType = event.type;

  // Idempotency: record the event first, so Stripe retries don't double-credit.
  const existing = await c.env.DB
    .prepare(`SELECT "status" FROM stripe_webhook_event WHERE "stripeEventId" = ? LIMIT 1`)
    .bind(eventId)
    .first()
    .catch(() => null as any);

  if (existing?.status === "ok") {
    return c.json({ ok: true, alreadyProcessed: true });
  }

  if (!existing) {
    const insertResult = await c.env.DB.prepare(
      `INSERT INTO stripe_webhook_event ("id", "createdAt", "updatedAt", "updateCounter", "stripeEventId", "type", "status", "processedAt", "lastError")
       SELECT ?, ?, ?, 0, ?, ?, ?, NULL, NULL
       WHERE NOT EXISTS (SELECT 1 FROM stripe_webhook_event WHERE "stripeEventId" = ?)
       RETURNING "id"`
    )
      .bind(`swev_${createId()}`, now, now, eventId, eventType, "processing", eventId)
      .all()
      .catch(() => null);

    const insertedId = (insertResult?.results as Array<{ id: string }> | undefined)?.[0]?.id;
    if (!insertedId) {
      // Another request inserted it concurrently; treat it as already handled by another worker.
      return c.json({ ok: true, alreadyProcessed: true });
    }
  }

  try {
    if (event.type === "payment_intent.succeeded") {
      const intent = event.data.object as Stripe.PaymentIntent;
      const userId = intent.metadata?.userId;
      const creditsStr = intent.metadata?.credits;

      const credits = creditsStr ? Number.parseInt(creditsStr, 10) : NaN;
      if (!userId || !Number.isFinite(credits) || credits <= 0) {
        await c.env.DB.prepare(
          `UPDATE stripe_webhook_event SET "status" = ?, "processedAt" = ?, "updatedAt" = ? WHERE "stripeEventId" = ?`
        )
          .bind("ok", now, now, eventId)
          .run();
        return c.json({ ok: true, skipped: true });
      }

      const expirationDate = new Date(Date.now() + ms(`${CREDITS_EXPIRATION_YEARS} years`));
      const transactionId = `ctxn_${createId()}`;

      const insertResult = await c.env.DB.prepare(
        `INSERT INTO credit_transaction ("id", "createdAt", "updatedAt", "updateCounter", "userId", "amount", "remainingAmount", "type", "description", "expirationDate", "expirationDateProcessedAt", "paymentIntentId")
         SELECT ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, NULL, ?
         WHERE NOT EXISTS (
           SELECT 1 FROM credit_transaction WHERE "paymentIntentId" = ? AND "type" = ?
         )
         RETURNING "id"`
      )
        .bind(
          transactionId,
          now,
          now,
          userId,
          credits,
          credits,
          CREDIT_TRANSACTION_TYPE.PURCHASE,
          `Purchased ${credits} credits`,
          expirationDate.getTime(),
          intent.id,
          intent.id,
          CREDIT_TRANSACTION_TYPE.PURCHASE
        )
        .all();

      const inserted = (insertResult.results as Array<{ id: string }> | undefined)?.[0]?.id;
      if (inserted) {
        await c.env.DB
          .prepare(`UPDATE "user" SET "currentCredits" = "currentCredits" + ? WHERE "id" = ?`)
          .bind(credits, userId)
          .run();
        await updateAllSessionsOfUser({ env: c.env, userId });
      }
    }

    await c.env.DB
      .prepare(`UPDATE stripe_webhook_event SET "status" = ?, "processedAt" = ?, "updatedAt" = ? WHERE "stripeEventId" = ?`)
      .bind("ok", now, now, eventId)
      .run();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await c.env.DB.prepare(
      `UPDATE stripe_webhook_event SET "status" = ?, "processedAt" = ?, "updatedAt" = ?, "lastError" = ? WHERE "stripeEventId" = ?`
    )
      .bind("failed", now, now, message.slice(0, 2000), eventId)
      .run()
      .catch(() => {});
    throw error;
  }

  return c.json({ ok: true });
});
