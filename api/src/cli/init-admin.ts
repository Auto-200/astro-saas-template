// 这个命令用于一次性初始化管理员账号，重复执行会安全跳过。
import { createId } from "@paralleldrive/cuid2";
import { eq } from "drizzle-orm";
import { createDB, ROLES_ENUM, userTable } from "@pkg/db";

import { hashPassword } from "../api/lib/password-hasher";

const databaseUrl = process.env.DATABASE_URL ?? "";
const email = String(process.env.INIT_ADMIN_EMAIL ?? "").trim().toLowerCase();
const password = String(process.env.INIT_ADMIN_PASSWORD ?? "");

if (!databaseUrl) {
  throw new Error("DATABASE_URL is required");
}
if (!email) {
  throw new Error("INIT_ADMIN_EMAIL is required");
}
if (!password || password.length < 6) {
  throw new Error("INIT_ADMIN_PASSWORD is required and must be at least 6 characters");
}

const db = createDB({ DATABASE_URL: databaseUrl });
const existing = await db.query.userTable.findFirst({
  where: eq(userTable.email, email),
  columns: {
    id: true,
    role: true,
    email: true
  }
});

if (existing?.id && existing.role === ROLES_ENUM.ADMIN) {
  console.log("管理员已初始化，跳过。");
  process.exit(0);
}

const passwordHash = await hashPassword({ password });
const now = new Date();

if (existing?.id) {
  await db
    .update(userTable)
    .set({
      role: ROLES_ENUM.ADMIN,
      passwordHash,
      emailVerified: now,
      updatedAt: now
    })
    .where(eq(userTable.id, existing.id));
  console.log(`管理员已升级：${email}`);
  process.exit(0);
}

await db.insert(userTable).values({
  id: `usr_${createId()}`,
  email,
  role: ROLES_ENUM.ADMIN,
  passwordHash,
  emailVerified: now,
  preferredLocale: "en"
});

console.log(`管理员已创建：${email}`);
