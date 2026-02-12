# 本地开发环境配置指南

## 🚀 快速启动

### 1. 配置环境变量

项目使用**统一的 `.env` 文件**管理所有环境变量：

```bash
# 复制示例文件
cp .env.example .env

# 查看配置
cat .env
```

**重要**：所有服务（API、Web、数据库迁移）都从根目录的 `.env` 文件读取配置。

### 2. 启动基础设施服务

```bash
# 启动 Postgres + Redis + MinIO
docker compose -f docker-compose.dev.yml up -d

# 查看服务状态
docker compose -f docker-compose.dev.yml ps
```

### 2. 启动 API 服务

```bash
# 终端 1
cd api
bun install  # 首次需要安装依赖
bun dev
```

访问：http://localhost:3000

### 3. 启动 Web 服务

```bash
# 终端 2
cd web
bun install  # 首次需要安装依赖
bun dev
```

访问：http://localhost:4321

## 📊 服务地址

| 服务 | 地址 | 说明 |
|------|------|------|
| **Web 应用** | http://localhost:4321 | Astro SSR 前端 |
| **API 服务** | http://localhost:3000 | Bun + Elysia 后端 |
| **Postgres** | localhost:5432 | 数据库（用户：postgres/postgres） |
| **Redis** | localhost:6379 | 缓存和 Session |
| **MinIO API** | http://localhost:9000 | 对象存储 API |
| **MinIO 控制台** | http://localhost:9001 | 对象存储管理界面（minioadmin/minioadmin） |

## 🛠️ 常用命令

### 基础设施管理

```bash
# 启动服务
docker compose -f docker-compose.dev.yml up -d

# 停止服务
docker compose -f docker-compose.dev.yml down

# 查看日志
docker compose -f docker-compose.dev.yml logs -f

# 重启单个服务
docker compose -f docker-compose.dev.yml restart db
```

### 数据库操作

所有数据库命令都会自动从根目录的 `.env` 文件读取 `DATABASE_URL`：

```bash
# 运行数据库迁移
bun run db:migrate

# 生成迁移文件（修改 schema 后）
bun run db:generate -- --name your_migration

# 直接推送 schema（开发环境快速迭代）
bun run db:push

# 启动 Drizzle Studio（数据库 GUI）
bun run db:studio

# 连接数据库
docker exec -it astro-dev-db psql -U postgres -d app
```

**迁移输出示例：**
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

### 初始化管理员（可选）

```bash
cd api
INIT_ADMIN_EMAIL=admin@example.com \
INIT_ADMIN_PASSWORD=yourpassword \
bun run init-admin
```

## 🔧 环境变量

API 和 Web 服务会自动读取各自目录下的 `.env` 文件。已配置的环境变量：

```env
# 数据库
DATABASE_URL=postgres://postgres:postgres@localhost:5432/app

# Redis
REDIS_URL=redis://localhost:6379

# 对象存储
S3_ENDPOINT=http://localhost:9000
S3_ACCESS_KEY_ID=minioadmin
S3_SECRET_ACCESS_KEY=minioadmin
S3_BUCKET=app
S3_REGION=us-east-1
S3_FORCE_PATH_STYLE=true
```

## 📝 开发流程

1. **启动基础设施**：`docker compose -f docker-compose.dev.yml up -d`
2. **启动 API**：`cd api && bun dev`
3. **启动 Web**：`cd web && bun dev`
4. **访问应用**：http://localhost:4321
5. **开发调试**：修改代码会自动热重载

## ⚠️ 注意事项

- 本地开发不使用 Nginx 代理，Web 和 API 分别运行在不同端口
- Web 服务在 4321 端口，API 服务在 3000 端口
- 前端通过相对路径 `/api/*` 访问后端，需要配置代理或 CORS
- 数据持久化在 Docker volumes 中，删除容器不会丢失数据

## 🐛 故障排查

### 端口被占用

```bash
# 检查端口占用
lsof -i :4321  # Web
lsof -i :3000  # API
lsof -i :5432  # Postgres
lsof -i :6379  # Redis
lsof -i :9000  # MinIO
```

### 数据库连接失败

```bash
# 检查数据库状态
docker compose -f docker-compose.dev.yml ps db

# 查看数据库日志
docker compose -f docker-compose.dev.yml logs db
```

### Redis 连接失败

```bash
# 测试 Redis 连接
docker exec -it astro-dev-redis redis-cli ping
```
