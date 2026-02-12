import ms from "ms";
import { and, asc, desc, eq, gt, isNull, lt, or, sql } from "drizzle-orm";
import { createDB, creditTransactionTable, CREDIT_TRANSACTION_TYPE, purchasedItemsTable, userTable } from "@pkg/db";

import type { Env } from "../../env";
import { CREDITS_EXPIRATION_YEARS, CREDIT_PACKAGES, DISABLE_CREDIT_BILLING_SYSTEM, FREE_MONTHLY_CREDITS } from "../consts";
import { updateAllSessionsOfUser, updateKVSession, type KVSession } from "./session";

export type CreditPackage = (typeof CREDIT_PACKAGES)[number];

export function getCreditPackage(packageId: string): CreditPackage | undefined {
  return CREDIT_PACKAGES.find((pkg) => pkg.id === packageId);
}

function shouldRefreshCredits(session: KVSession, currentTime: Date): boolean {
  if (!session.user.lastCreditRefreshAt) return true;

  const lastRefresh = new Date(session.user.lastCreditRefreshAt);
  const year = lastRefresh.getFullYear();
  const month = lastRefresh.getMonth();
  const day = lastRefresh.getDate();

  let oneMonthAfterLastRefresh = new Date(year, month + 1, day);
  if (oneMonthAfterLastRefresh.getDate() !== day) {
    oneMonthAfterLastRefresh = new Date(year, month + 2, 0);
  }
  oneMonthAfterLastRefresh.setHours(
    lastRefresh.getHours(),
    lastRefresh.getMinutes(),
    lastRefresh.getSeconds(),
    lastRefresh.getMilliseconds()
  );

  return currentTime >= oneMonthAfterLastRefresh;
}

async function processExpiredCredits(params: { env: Env; userId: string; currentTime: Date }) {
  if (DISABLE_CREDIT_BILLING_SYSTEM) return;
  if (!params.env.DB) return;
  const db = createDB({ DB: params.env.DB });

  const expiredTransactions = await db.query.creditTransactionTable.findMany({
    where: and(
      eq(creditTransactionTable.userId, params.userId),
      lt(creditTransactionTable.expirationDate, params.currentTime),
      isNull(creditTransactionTable.expirationDateProcessedAt),
      gt(creditTransactionTable.remainingAmount, 0)
    ),
    orderBy: [
      desc(
        sql`CASE WHEN ${creditTransactionTable.type} = ${CREDIT_TRANSACTION_TYPE.MONTHLY_REFRESH} THEN 1 ELSE 0 END`
      ),
      asc(creditTransactionTable.createdAt),
    ],
  });

  for (const transaction of expiredTransactions) {
    try {
      const updateResult = await db
        .update(creditTransactionTable)
        .set({
          expirationDateProcessedAt: params.currentTime,
          remainingAmount: 0,
        })
        .where(
          and(
            eq(creditTransactionTable.id, transaction.id),
            isNull(creditTransactionTable.expirationDateProcessedAt),
            eq(creditTransactionTable.remainingAmount, transaction.remainingAmount)
          )
        )
        .returning({ id: creditTransactionTable.id });

      if (!updateResult || updateResult.length === 0) continue;

      await db
        .update(userTable)
        .set({ currentCredits: sql`${userTable.currentCredits} - ${transaction.remainingAmount}` })
        .where(eq(userTable.id, params.userId));
    } catch (error) {
      console.error(`Failed to process expired credits for transaction ${transaction.id}:`, error);
    }
  }
}

export async function addUserCredits(params: { env: Env; userId: string; creditsToAdd: number }) {
  if (DISABLE_CREDIT_BILLING_SYSTEM) return;
  if (!params.env.DB) return;
  const db = createDB({ DB: params.env.DB });
  await db
    .update(userTable)
    .set({ currentCredits: sql`${userTable.currentCredits} + ${params.creditsToAdd}` })
    .where(eq(userTable.id, params.userId));
}

export async function logTransaction(params: {
  env: Env;
  userId: string;
  amount: number;
  description: string;
  type: keyof typeof CREDIT_TRANSACTION_TYPE;
  expirationDate?: Date;
  paymentIntentId?: string;
}) {
  if (DISABLE_CREDIT_BILLING_SYSTEM) return;
  if (!params.env.DB) return;
  const db = createDB({ DB: params.env.DB });
  await db.insert(creditTransactionTable).values({
    userId: params.userId,
    amount: params.amount,
    remainingAmount: params.amount,
    type: params.type,
    description: params.description,
    expirationDate: params.expirationDate,
    paymentIntentId: params.paymentIntentId,
  });
}

export async function addFreeMonthlyCreditsIfNeeded(params: { env: Env; session: KVSession }): Promise<number> {
  if (DISABLE_CREDIT_BILLING_SYSTEM) return 0;
  if (!params.env.DB) return params.session.user.currentCredits;

  const currentTime = new Date();
  if (!shouldRefreshCredits(params.session, currentTime)) return params.session.user.currentCredits;

  const db = createDB({ DB: params.env.DB });
  const user = await db.query.userTable.findFirst({
    where: eq(userTable.id, params.session.userId),
    columns: { lastCreditRefreshAt: true, currentCredits: true },
  });

  const dbLastRefreshAt = user?.lastCreditRefreshAt ? new Date(user.lastCreditRefreshAt) : null;
  if (!shouldRefreshCredits({ ...params.session, user: { ...params.session.user, lastCreditRefreshAt: dbLastRefreshAt } }, currentTime)) {
    await updateKVSession({
      env: params.env,
      sessionId: params.session.id,
      userId: params.session.userId,
      expiresAtOrUpdates: new Date(params.session.expiresAt),
    });
    return user?.currentCredits ?? 0;
  }

  const year = currentTime.getFullYear();
  const month = currentTime.getMonth();
  const day = currentTime.getDate();
  let oneMonthAgo = new Date(year, month - 1, day);
  if (oneMonthAgo.getDate() !== day) oneMonthAgo = new Date(year, month, 0);
  oneMonthAgo.setHours(currentTime.getHours(), currentTime.getMinutes(), currentTime.getSeconds(), currentTime.getMilliseconds());

  const updateResult = await db
    .update(userTable)
    .set({ lastCreditRefreshAt: currentTime })
    .where(
      and(
        eq(userTable.id, params.session.userId),
        or(isNull(userTable.lastCreditRefreshAt), lt(userTable.lastCreditRefreshAt, oneMonthAgo))
      )
    )
    .returning({ lastCreditRefreshAt: userTable.lastCreditRefreshAt });

  if (!updateResult || updateResult.length === 0) {
    const currentUser = await db.query.userTable.findFirst({
      where: eq(userTable.id, params.session.userId),
      columns: { currentCredits: true },
    });
    return currentUser?.currentCredits ?? 0;
  }

  await processExpiredCredits({ env: params.env, userId: params.session.userId, currentTime });

  const expirationDate = new Date(currentTime);
  expirationDate.setMonth(expirationDate.getMonth() + 1);

  await addUserCredits({ env: params.env, userId: params.session.userId, creditsToAdd: FREE_MONTHLY_CREDITS });
  await logTransaction({
    env: params.env,
    userId: params.session.userId,
    amount: FREE_MONTHLY_CREDITS,
    description: "Free monthly credits",
    type: CREDIT_TRANSACTION_TYPE.MONTHLY_REFRESH,
    expirationDate,
  });

  await updateAllSessionsOfUser({ env: params.env, userId: params.session.userId });

  const updatedUser = await db.query.userTable.findFirst({
    where: eq(userTable.id, params.session.userId),
    columns: { currentCredits: true },
  });

  return updatedUser?.currentCredits ?? 0;
}

export async function consumeCredits(params: { env: Env; userId: string; amount: number; description: string }) {
  if (DISABLE_CREDIT_BILLING_SYSTEM) return 0;
  if (!params.env.DB) throw new Error("DB not configured");
  const db = createDB({ DB: params.env.DB });

  const user = await db.query.userTable.findFirst({
    where: eq(userTable.id, params.userId),
    columns: { currentCredits: true },
  });
  if (!user || user.currentCredits < params.amount) throw new Error("Insufficient credits");

  const activeTransactions = await db.query.creditTransactionTable.findMany({
    where: and(
      eq(creditTransactionTable.userId, params.userId),
      gt(creditTransactionTable.remainingAmount, 0),
      isNull(creditTransactionTable.expirationDateProcessedAt),
      or(isNull(creditTransactionTable.expirationDate), gt(creditTransactionTable.expirationDate, new Date()))
    ),
    orderBy: [asc(creditTransactionTable.createdAt)],
  });

  let remainingToDeduct = params.amount;
  let actuallyDeducted = 0;

  for (const transaction of activeTransactions) {
    if (remainingToDeduct <= 0) break;
    const deductFromThis = Math.min(transaction.remainingAmount, remainingToDeduct);
    const newRemainingAmount = transaction.remainingAmount - deductFromThis;

    const updateResult = await db
      .update(creditTransactionTable)
      .set({ remainingAmount: newRemainingAmount })
      .where(and(eq(creditTransactionTable.id, transaction.id), eq(creditTransactionTable.remainingAmount, transaction.remainingAmount)))
      .returning({ remainingAmount: creditTransactionTable.remainingAmount });

    if (updateResult && updateResult.length > 0) {
      actuallyDeducted += deductFromThis;
      remainingToDeduct -= deductFromThis;
    }
  }

  if (actuallyDeducted < params.amount) throw new Error("Insufficient credits - concurrent modification detected");

  const userUpdateResult = await db
    .update(userTable)
    .set({ currentCredits: sql`${userTable.currentCredits} - ${params.amount}` })
    .where(and(eq(userTable.id, params.userId), sql`${userTable.currentCredits} >= ${params.amount}`))
    .returning({ currentCredits: userTable.currentCredits });

  if (!userUpdateResult || userUpdateResult.length === 0) throw new Error("Insufficient credits");

  await db.insert(creditTransactionTable).values({
    userId: params.userId,
    amount: -params.amount,
    remainingAmount: 0,
    type: CREDIT_TRANSACTION_TYPE.USAGE,
    description: params.description,
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  await updateAllSessionsOfUser({ env: params.env, userId: params.userId });
  return userUpdateResult[0].currentCredits;
}

export async function getCreditTransactions(params: { env: Env; userId: string; page?: number; limit?: number }) {
  if (DISABLE_CREDIT_BILLING_SYSTEM) {
    return { transactions: [], pagination: { total: 0, pages: 0, current: params.page ?? 1 } };
  }
  if (!params.env.DB) throw new Error("DB not configured");
  const db = createDB({ DB: params.env.DB });
  const page = params.page ?? 1;
  const limit = params.limit ?? 10;

  const transactions = await db.query.creditTransactionTable.findMany({
    where: eq(creditTransactionTable.userId, params.userId),
    orderBy: [desc(creditTransactionTable.createdAt)],
    limit,
    offset: (page - 1) * limit,
    columns: { expirationDateProcessedAt: false, remainingAmount: false, userId: false },
  });

  const total = await db
    .select({ count: sql<number>`count(*)` })
    .from(creditTransactionTable)
    .where(eq(creditTransactionTable.userId, params.userId))
    .then((r) => r[0].count);

  return { transactions, pagination: { total, pages: Math.ceil(total / limit), current: page } };
}

export async function getUserPurchasedItems(params: { env: Env; userId: string }) {
  if (!params.env.DB) return new Set<string>();
  const db = createDB({ DB: params.env.DB });
  const purchasedItems = await db.query.purchasedItemsTable.findMany({
    where: eq(purchasedItemsTable.userId, params.userId),
  });
  return new Set(purchasedItems.map((item) => `${item.itemType}:${item.itemId}`));
}

export async function getCreditExpirationDateForPurchase() {
  return new Date(Date.now() + ms(`${CREDITS_EXPIRATION_YEARS} years`));
}

