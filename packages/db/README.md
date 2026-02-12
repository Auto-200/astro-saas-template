# @pkg/db

数据库 schema 和迁移管理。

## 环境变量配置

项目使用**统一的 `.env` 文件**（位于项目根目录）管理所有环境变量。

### 自动加载

迁移脚本会自动从项目根目录的 `.env` 文件读取 `DATABASE_URL`：

```bash
# 只需运行，无需手动设置环境变量
bun run db:migrate
```

### 手动设置（可选）

如果需要覆盖环境变量，可以使用命令行参数：

```bash
bun run db:migrate --url="postgres://user:pass@host:port/db"
```

## 可用命令

### `db:migrate` - 运行迁移（推荐）

应用所有未执行的 SQL 迁移文件到数据库：

```bash
DATABASE_URL="postgres://postgres:postgres@localhost:5432/app" \
bun run db:migrate
```

输出示例：
```
🔍 检查数据库连接...
✅ 数据库连接成功

📂 找到 3 个迁移文件

  ✓ 跳过（已执行）: 0000_init.sql
  ▶ 执行: 0001_add_user_avatar.sql
  ✅ 完成: 0001_add_user_avatar.sql

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📊 迁移统计：
   ✅ 新执行: 1
   ✓  已跳过: 1
   📁 总文件: 2
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

🎉 迁移完成！
```

### `db:generate` - 生成迁移文件

当你修改了 `src/db/schema.ts` 后，生成迁移文件：

```bash
DATABASE_URL="postgres://postgres:postgres@localhost:5432/app" \
bun run db:generate -- --name your_migration_name
```

这会在 `src/db/migrations/` 目录下生成一个新的 SQL 文件。

### `db:push` - 直接推送 schema（开发环境）

在开发环境中，可以直接推送 schema 变更到数据库，跳过迁移文件：

```bash
DATABASE_URL="postgres://postgres:postgres@localhost:5432/app" \
bun run db:push
```

⚠️ **注意**：生产环境建议使用 `db:migrate`。

### `db:studio` - 启动 Drizzle Studio

启动数据库 GUI 管理界面：

```bash
DATABASE_URL="postgres://postgres:postgres@localhost:5432/app" \
bun run db:studio
```

访问：https://local.drizzle.studio

## 开发工作流

### 1. 修改 Schema

编辑 `src/db/schema.ts`：

```typescript
export const users = pgTable('users', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  // 添加新字段
  avatar: text('avatar'),
});
```

### 2. 生成迁移（推荐）

```bash
DATABASE_URL="..." bun run db:generate -- --name add_user_avatar
```

检查生成的 SQL 文件：`src/db/migrations/0004_add_user_avatar.sql`

### 3. 应用迁移

```bash
DATABASE_URL="..." bun run db:migrate
```

### 或者：直接推送（快速开发）

```bash
DATABASE_URL="..." bun run db:push
```

## 迁移文件管理

- 迁移文件存储在 `src/db/migrations/`
- 文件命名格式：`0000_init.sql`, `0001_xxx.sql`, ...
- 迁移记录存储在数据库的 `schema_migrations` 表中
- 已执行的迁移不会重复执行
- 迁移在事务中执行，失败会自动回滚

## 环境变量

所有命令都需要 `DATABASE_URL` 环境变量：

```bash
export DATABASE_URL="postgres://postgres:postgres@localhost:5432/app"
```

或者在命令前添加：

```bash
DATABASE_URL="postgres://..." bun run db:migrate
```

## 与参考项目的对比

| 参考项目 (Cloudflare D1) | 我们的项目 (Postgres) |
|------------------------|---------------------|
| `wrangler d1 migrations apply` | `bun run db:migrate` |
| SQLite 语法 | Postgres 语法 |
| `.sqlite` 文件 | Docker 容器中的 Postgres |

## 参考

本项目基于 [cloudflare-workers-astro-saas-template](../../reference/cloudflare-workers-astro-saas-template/)，
但使用 Postgres 替代 Cloudflare D1。
