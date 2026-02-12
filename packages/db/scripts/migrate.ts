#!/usr/bin/env bun
/**
 * 数据库迁移脚本
 * 类似于 wrangler d1 migrations apply 的功能
 * 
 * 使用方法：
 *   bun run db:migrate
 *   
 * 会自动从项目根目录的 .env 文件读取 DATABASE_URL
 */

import { Pool } from "pg";
import { readdirSync, readFileSync, existsSync } from "fs";
import { join } from "path";
import { fileURLToPath } from "url";
import { dirname } from "path";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const MIGRATIONS_DIR = join(__dirname, "../src/db/migrations");
const ROOT_DIR = join(__dirname, "../../../");
const ENV_FILE = join(ROOT_DIR, ".env");

// 加载 .env 文件
function loadEnv() {
  if (!existsSync(ENV_FILE)) {
    return;
  }
  
  const envContent = readFileSync(ENV_FILE, "utf-8");
  const lines = envContent.split("\n");
  
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    
    const [key, ...valueParts] = trimmed.split("=");
    const value = valueParts.join("=").trim();
    
    if (key && value && !process.env[key]) {
      process.env[key] = value;
    }
  }
}

async function migrate() {
  // 加载环境变量
  loadEnv();
  
  const databaseUrl = process.env.DATABASE_URL || 
    process.argv.find((arg: string) => arg.startsWith("--url="))?.split("=")[1];
  
  if (!databaseUrl) {
    console.error("❌ 错误：DATABASE_URL 环境变量未设置");
    console.error("请在项目根目录创建 .env 文件并设置 DATABASE_URL");
    console.error("");
    console.error("示例 .env 文件：");
    console.error("  DATABASE_URL=postgres://postgres:postgres@localhost:5432/app");
    console.error("");
    console.error("或者使用命令行参数：");
    console.error("  bun run db:migrate --url='postgres://...'");
    process.exit(1);
  }

  const pool = new Pool({ connectionString: databaseUrl });

  try {
    console.log("🔍 检查数据库连接...");
    await pool.query("SELECT 1");
    console.log("✅ 数据库连接成功\n");

    // 确保 schema_migrations 表存在
    await pool.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name TEXT PRIMARY KEY,
        ran_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    // 获取已执行的迁移
    const { rows } = await pool.query("SELECT name FROM schema_migrations");
    const executedMigrations = new Set(rows.map((r: { name: string }) => r.name));

    // 读取所有迁移文件
    const files = readdirSync(MIGRATIONS_DIR)
      .filter((f: string) => f.endsWith(".sql"))
      .sort();

    if (files.length === 0) {
      console.log("📭 没有找到迁移文件");
      return;
    }

    console.log(`📂 找到 ${files.length} 个迁移文件\n`);

    let applied = 0;
    let skipped = 0;

    for (const file of files) {
      const migrationName = file;

      if (executedMigrations.has(migrationName)) {
        console.log(`  ✓ 跳过（已执行）: ${migrationName}`);
        skipped++;
        continue;
      }

      console.log(`  ▶ 执行: ${migrationName}`);
      
      const sql = readFileSync(join(MIGRATIONS_DIR, file), "utf-8");
      
      try {
        await pool.query("BEGIN");
        await pool.query(sql);
        await pool.query(
          "INSERT INTO schema_migrations (name) VALUES ($1)",
          [migrationName]
        );
        await pool.query("COMMIT");
        console.log(`  ✅ 完成: ${migrationName}\n`);
        applied++;
      } catch (error) {
        await pool.query("ROLLBACK");
        console.error(`  ❌ 失败: ${migrationName}`);
        console.error(error);
        process.exit(1);
      }
    }

    console.log("━".repeat(50));
    console.log(`📊 迁移统计：`);
    console.log(`   ✅ 新执行: ${applied}`);
    console.log(`   ✓  已跳过: ${skipped}`);
    console.log(`   📁 总文件: ${files.length}`);
    console.log("━".repeat(50));

    if (applied > 0) {
      console.log("\n🎉 迁移完成！");
    } else {
      console.log("\n✨ 数据库已是最新状态");
    }

  } catch (error) {
    console.error("\n❌ 迁移失败：", error);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

migrate();
