# 生产环境数据库迁移最佳实践

## 🎯 核心原则

1. **零停机部署** - 迁移过程中服务不中断
2. **可回滚** - 任何时候都能安全回滚到上一版本
3. **向后兼容** - 新旧版本代码都能正常工作
4. **自动化** - CI/CD 流程自动执行迁移
5. **备份优先** - 迁移前必须备份

---

## 📊 迁移策略

### 策略 1：蓝绿部署（推荐）

```
┌─────────────┐
│   用户请求   │
└──────┬──────┘
       │
   ┌───▼────┐
   │ 负载均衡│
   └───┬────┘
       │
   ┌───┴────────────┐
   │                │
┌──▼───┐        ┌───▼──┐
│ 蓝环境│        │绿环境 │
│ v1.0 │        │ v1.1 │
└──────┘        └──────┘
   │                │
   └────────┬───────┘
            │
        ┌───▼────┐
        │ 数据库  │
        │ v1.0   │
        └────────┘
```

**流程**：
1. 绿环境运行迁移脚本
2. 验证迁移成功
3. 切换流量到绿环境
4. 蓝环境保留用于回滚

---

### 策略 2：滚动更新

```
实例 1: v1.0 ──► v1.1 ──► v1.1
实例 2: v1.0 ──► v1.0 ──► v1.1
实例 3: v1.0 ──► v1.0 ──► v1.0
```

**流程**：
1. 逐个更新实例
2. 确保始终有实例在线
3. 迁移脚本只运行一次

---

## 🔄 Drizzle 迁移工作流

### 1. 开发阶段

```bash
# 1. 修改 schema
vim packages/db/src/db/schema.ts

# 2. 生成迁移文件
bun run db:generate -- --name add_user_avatar

# 3. 检查生成的 SQL
cat packages/db/src/db/migrations/0004_add_user_avatar.sql

# 4. 本地测试
bun run db:migrate
```

### 2. 代码审查

**检查清单**：
- [ ] 迁移文件是否正确
- [ ] 是否有破坏性变更（DROP TABLE、DELETE 等）
- [ ] 是否向后兼容
- [ ] 大表是否需要分批迁移
- [ ] 是否需要添加索引（避免锁表）

### 3. CI/CD 流程

```yaml
# .github/workflows/deploy.yml
name: Deploy

on:
  push:
    branches: [main]

jobs:
  migrate:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      
      - name: Backup database
        run: |
          pg_dump $DATABASE_URL > backup_$(date +%Y%m%d_%H%M%S).sql
          # 上传到 S3
      
      - name: Run migrations
        run: |
          bun run db:migrate
        env:
          DATABASE_URL: ${{ secrets.DATABASE_URL }}
      
      - name: Verify migration
        run: |
          # 验证迁移是否成功
          bun run scripts/verify-migration.ts
  
  deploy:
    needs: migrate
    runs-on: ubuntu-latest
    steps:
      - name: Deploy application
        run: |
          # 部署新版本代码
```

---

## 🛡️ 安全迁移规则

### 规则 1：向后兼容的 Schema 变更

**✅ 安全的操作**：
```sql
-- 添加可空列
ALTER TABLE users ADD COLUMN avatar TEXT;

-- 添加有默认值的列
ALTER TABLE users ADD COLUMN created_at TIMESTAMPTZ DEFAULT NOW();

-- 添加索引（CONCURRENTLY 避免锁表）
CREATE INDEX CONCURRENTLY idx_users_email ON users(email);

-- 添加新表
CREATE TABLE posts (...);
```

**❌ 危险的操作**：
```sql
-- 删除列（会破坏旧版本代码）
ALTER TABLE users DROP COLUMN avatar;

-- 重命名列
ALTER TABLE users RENAME COLUMN name TO full_name;

-- 删除表
DROP TABLE old_table;

-- 修改列类型
ALTER TABLE users ALTER COLUMN id TYPE BIGINT;
```

---

### 规则 2：多阶段迁移

**阶段 1：添加新字段（v1.1）**
```sql
-- 迁移 0004: 添加 avatar 列
ALTER TABLE users ADD COLUMN avatar TEXT;
```

**阶段 2：代码使用新字段（v1.2）**
```typescript
// 新代码开始写入 avatar
await db.update(users).set({ avatar: url }).where(eq(users.id, userId));
```

**阶段 3：删除旧字段（v1.3）**
```sql
-- 迁移 0005: 删除旧的 avatar_url 列
ALTER TABLE users DROP COLUMN avatar_url;
```

---

### 规则 3：大表迁移

**问题**：大表 ALTER 会锁表很久

**解决方案**：

```sql
-- 1. 创建新表结构
CREATE TABLE users_new (
  LIKE users INCLUDING ALL,
  avatar TEXT
);

-- 2. 分批迁移数据
INSERT INTO users_new 
SELECT *, NULL as avatar FROM users 
WHERE id BETWEEN 1 AND 10000;

-- 3. 创建索引
CREATE INDEX CONCURRENTLY idx_users_new_email ON users_new(email);

-- 4. 重命名表（快速操作）
BEGIN;
LOCK TABLE users IN EXCLUSIVE MODE;
ALTER TABLE users RENAME TO users_old;
ALTER TABLE users_new RENAME TO users;
COMMIT;

-- 5. 删除旧表
DROP TABLE users_old;
```

---

## 🚀 实际部署流程

### 方案 A：手动部署（小团队）

```bash
# 1. 备份数据库
pg_dump $DATABASE_URL > backup_$(date +%Y%m%d).sql

# 2. 运行迁移
bun run db:migrate

# 3. 验证迁移
psql $DATABASE_URL -c "SELECT * FROM schema_migrations ORDER BY ran_at DESC LIMIT 5;"

# 4. 部署新代码
git pull origin main
bun install
bun run build
pm2 restart app

# 5. 健康检查
curl https://your-domain.com/api/health
```

---

### 方案 B：CI/CD 自动化（推荐）

```yaml
# .github/workflows/deploy.yml
name: Deploy to Production

on:
  push:
    branches: [main]

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      - run: bun install
      - run: bun test

  migrate:
    needs: test
    runs-on: ubuntu-latest
    environment: production
    steps:
      - uses: actions/checkout@v3
      
      - name: Install dependencies
        run: bun install
      
      - name: Backup database
        run: |
          pg_dump "${{ secrets.DATABASE_URL }}" > backup.sql
          aws s3 cp backup.sql s3://your-bucket/backups/
      
      - name: Run migrations
        run: bun run db:migrate
        env:
          DATABASE_URL: ${{ secrets.DATABASE_URL }}
      
      - name: Verify migrations
        run: |
          psql "${{ secrets.DATABASE_URL }}" -c "SELECT * FROM schema_migrations ORDER BY ran_at DESC LIMIT 5;"

  deploy:
    needs: migrate
    runs-on: ubuntu-latest
    environment: production
    steps:
      - name: Deploy to production
        run: |
          # 部署到 Kubernetes / Docker Swarm / PM2
          kubectl set image deployment/app app=your-image:v1.2.0
```

---

## 🔙 回滚策略

### 场景 1：迁移失败

```bash
# 1. 恢复备份
psql $DATABASE_URL < backup_20260212.sql

# 2. 回滚代码
git checkout v1.0.0

# 3. 重启服务
pm2 restart app
```

---

### 场景 2：迁移成功但代码有问题

```bash
# 1. 回滚代码（数据库保持新版本）
git checkout v1.0.0

# 2. 重启服务
pm2 restart app

# 注意：确保旧代码兼容新数据库结构
```

---

## 📋 检查清单

### 部署前

- [ ] 备份数据库
- [ ] 检查迁移文件
- [ ] 在测试环境验证迁移
- [ ] 确认回滚方案
- [ ] 通知团队部署时间

### 部署中

- [ ] 运行迁移脚本
- [ ] 验证迁移成功
- [ ] 部署新代码
- [ ] 健康检查

### 部署后

- [ ] 监控错误日志
- [ ] 验证功能正常
- [ ] 保留备份 7 天
- [ ] 记录部署日志

---

## 🛠️ Drizzle 特定最佳实践

### 1. 使用事务

```typescript
// 迁移脚本自动在事务中运行
await pool.query("BEGIN");
await pool.query(sql);
await pool.query("INSERT INTO schema_migrations...");
await pool.query("COMMIT");
```

### 2. 幂等性

```sql
-- 使用 IF NOT EXISTS
CREATE TABLE IF NOT EXISTS users (...);
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

-- 使用 ON CONFLICT
INSERT INTO schema_migrations (name) 
VALUES ('0004_add_avatar') 
ON CONFLICT DO NOTHING;
```

### 3. 版本控制

```bash
# 迁移文件命名
0000_init.sql
0001_add_email_templates.sql
0002_fix_newlines.sql
0003_add_stripe_webhook.sql
0004_add_user_avatar.sql  # 新迁移
```

---

## 📚 参考资料

- [Drizzle ORM 文档](https://orm.drizzle.team/docs/migrations)
- [PostgreSQL ALTER TABLE](https://www.postgresql.org/docs/current/sql-altertable.html)
- [零停机部署](https://martinfowler.com/bliki/BlueGreenDeployment.html)
- [数据库重构](https://databaserefactoring.com/)

---

## 💡 总结

**生产环境数据库迁移的关键**：

1. ✅ **自动化** - CI/CD 自动执行
2. ✅ **备份** - 迁移前必须备份
3. ✅ **向后兼容** - 多阶段迁移
4. ✅ **可回滚** - 保留旧版本
5. ✅ **监控** - 实时监控迁移状态
6. ✅ **测试** - 在测试环境先验证

**Drizzle + PostgreSQL 的优势**：

- SQL 迁移文件，完全控制
- 事务支持，失败自动回滚
- 版本化管理，易于追踪
- 与代码分离，独立部署
