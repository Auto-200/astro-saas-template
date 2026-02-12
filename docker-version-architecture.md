# Docker 版本架构规划（前端保持 Astro+React，后端改 Bun+Elysia，PG+Redis+对象存储：R2/MinIO）

> 目标：把现在偏 Cloudflare 的形态，改成“Docker / K8s 都能跑的一套服务”。对外访问体验尽量不变：仍然用同域名、同 cookie，路径还是 `/api/*`、`/dashboard/*`、`/admin/*` 这些。
>
> 本文只写规划，不改现有代码。

## 目录（方便你跳着看）

- 1. 你要的最终效果（验收标准）
- 2. Cloudflare 能力 → Docker/K8s 替换（对照表）
- 3. 总体架构总览（一个入口、proxy 分流）
- 4. 服务清单与职责（Docker/K8s 通用）
- 5. 入口与路由（统一走 `/api/*`、`/media/*`）
- 6. 数据访问边界（web 不直连 Postgres/Redis/对象存储）
- 7. 登录态与 Cookie（KV → Redis）
- 8. Redis 的其它用途（限流、版本号、缓存）
- 9. 对象存储与媒体（R2 / MinIO 兼容）
- 10. Chat WebSocket（多实例 + Redis Pub/Sub）
- 11. Postgres（版本、迁移、初始化管理员、旧数据策略）
- 12. 第三方能力（Google OAuth / Turnstile / Stripe / Resend / OpenAI）
- 13. 环境变量（按模块分组）
- 14. 部署与发布（同时兼容 Docker + K8s）
- 15. 运维最小闭环（探活 / 日志 / 备份 / 告警）
- 16. 落地顺序（按这个做最不容易卡）
- 17. 最终验收清单（跑完你按这个点点点）

---

## 1. 你要的最终效果（验收标准）

跑起来后，你只需要打开一个地址：`http://localhost:4321`

需要能做到：
- 注册 / 登录 / 退出 / 忘记密码 / 重置密码
- 进后台：`/dashboard`、`/admin`
- 博客：草稿预览、发布后能在 `/blog/*` 看见
- 图片：后台上传后能用 `/media/uploads/...` 访问
- Stripe webhook：能正确入账，重复回调不会重复加积分（幂等）（你配置了 Stripe 才验这一条）
- Chat：`/chat` WebSocket 能连、能发消息、刷新后历史还在

---

## 2. Cloudflare 能力 → Docker/K8s 替换（对照表）

| Cloudflare 现在的东西 | 它在项目里干啥 | Docker/K8s 里换成 |
|---|---|---|
| D1（数据库） | 用户/团队/积分/博客元数据/邮件模板/聊天记录等 | Postgres 16 |
| KV（键值存储） | 登录 session、一次性 token、限流、SEO/博客版本号、WS 票据 | Redis |
| R2（文件存储） | 博客正文 mdx、上传图片 | S3 兼容对象存储（R2 或 MinIO） |
| Durable Object（聊天） | WebSocket 连接管理 + 状态/缓存 | Elysia WebSocket + Redis Pub/Sub + PG 落库 |
| caches.default（公开缓存） | 博客/SEO 页面对游客做缓存 | 第一版先不做；后面需要再加 proxy 缓存 |

---

## 3. 总体架构总览（一个入口、proxy 分流）

核心想法（大白话）：
- 对外就一个入口（一个域名/一个端口），这样 cookie、路径、前端访问方式都好保持不变
- 前面放一个 `proxy` 网关，按路径把请求转给 `web` 或 `api`
- **按你拍板的硬规则**：`web` 不直接连 Postgres / Redis（这些只允许 `api` 连）

```mermaid
flowchart LR
  U[浏览器] --> P[proxy 网关 :4321]

  P -->|网页/SEO/博客/后台壳| W[web: Astro SSR（服务端渲染，Node）]
  P -->|/api/*| A[api: Bun + Elysia]
  P -->|/media/*| A
  P -->|WebSocket /api/agent/ws/connect| A

  W -->|SSR（服务端渲染）时请求 /api/*（走同域名）| P
  U -.->|媒体文件（线上：302 后直连）| S3
  A --> PG[(Postgres 16)]
  A --> R[(Redis)]
  A --> S3[(S3 对象存储：R2 或 MinIO)]
```

补一句你在意的点：为什么 `web` 用 Node 而不是 Bun？
- Astro 的 Node SSR 生态更成熟、更少坑。你后端用 Bun 没问题，但 `web` 这层先用 Node 跑更稳。

---

## 4. 服务清单与职责（Docker/K8s 通用）

建议拆 5～6 个组件（Docker 里是“几个容器”；K8s 里是“几个 Deployment/StatefulSet + Service”）：

1) `proxy`（反向代理 / 网关：Caddy / Nginx / Traefik 都行）
- 对外只暴露这一个入口
- 负责：按路径分流、代理 WebSocket、https 终止（K8s 下也可以在 Ingress 终止）

2) `web`（Astro SSR：服务端渲染，Node 跑）
- 负责：营销页/SEO/博客页面/后台页面壳（React SPA 挂载页）
- 所有“需要数据”的地方都去请求 `/api/*`（而不是直连数据库）

3) `api`（Bun + Elysia）
- 负责：所有 `/api/*`、所有 `/media/*`、所有 WebSocket
- 只有它能连接 Postgres / Redis / 对象存储

4) `db`（Postgres 16.x，稳定版）
- 只给 `api` 用

5) `redis`
- 只给 `api` 用（session / token / 限流 / WS 票据 / PubSub 等）

6) 对象存储（S3 兼容，二选一）
- 方案 A（本地推荐）：MinIO（起一个 `minio`）
- 方案 B（线上默认）：Cloudflare R2（不用起容器，通过 S3 API 访问）

---

## 5. 入口与路由（统一走 `/api/*`、`/media/*`）

### 5.1 对外只有一个端口（已定）
- 本地：`proxy:4321`
- 线上：通常是 `443`（https），但仍然是“对外只一个入口”的同一套逻辑

### 5.2 路由分发规则（已定）
为了“前端不用大改”，路径尽量保持现在这样：
- `/api/*` → `api`
- `/media/*` → `api`（给浏览器“拿文件/图片”的统一入口；线上会 302 跳到 R2，文件本体的流量不经过我们网关/服务器）
- WebSocket：`/api/agent/ws/connect` → `api`
- 其它所有路径（`/`、`/blog/*`、`/dashboard/*`、`/admin/*` 等）→ `web`

补充一个“只给内部用”的规则（跟第 6.3 章一致）：
- `/internal/*`：**不对外开放**（`proxy` 直接 404，不转发）；只有集群/容器内的 Job/CronJob/worker 才能直连 `api` 调用

### 5.3 web ↔ api 怎么走（你问的“是不是走 /api”）
结论：是的，**就走 `/api/*`**。

大白话解释：
- 浏览器访问网页：进 `web`
- `web` 做 SSR（服务端渲染）时需要数据：它就自己请求同域名的 `/api/*`
- 这个请求会先到 `proxy`，再被转发到 `api`

这样做的好处：
- cookie 还是浏览器那颗 cookie（不用另搞一套“内部认证”）
- 路径统一：以后你查问题/做网关策略也简单（所有数据都在 `/api`）

### 5.4 `/media/*` 到底是什么意思（大白话）
你可以把 `/media` 理解成：**“文件出口”**。

它不是一个新服务，也不是一个存储，它就是一个 URL 路径约定：
- 只要你在网页里看到图片/下载链接长这样：`/media/uploads/...`
- 就表示“这个文件在对象存储里（R2/MinIO），但我们用同域名的 `/media` 这个入口来访问它”

它的好处（你一看就懂）：
- 前端永远用同一个域名路径（`/media/...`），不用管你底下是 R2 还是 MinIO
- 以后你要加权限控制（比如“登录才给看某些文件”），也好统一做

实际发生了什么（分两种环境）：
- **线上用 R2**：浏览器请求 `/media/uploads/xxx.png` → `api` 校验一下 → 回一个 **302** → 浏览器自己去 R2 把文件下回来  
  - 这一步会“经过”我们的 `proxy/api` 一次，但只是一张很小的“跳转纸条”（302），**文件本体的流量不走我们网关**
- **本地用 MinIO**：浏览器请求 `/media/uploads/xxx.png` → `api` 去 MinIO 把文件读出来 → 再回给浏览器（本地这样最省事）

还有一个很关键的安全规则（我们前面也写了）：  
`/media/*` 只允许访问 `uploads/` 这种“本来就要给人看的文件”。  
像 `drafts/`、`published/` 这种博客正文（mdx）不要让人通过 `/media` 直接下载。

---

## 6. 数据访问边界（web 不直连 Postgres/Redis/对象存储）

你已经明确说了“web 不可能直连数据库”，我这边按规则写死：

### 6.1 Postgres / Redis：web 不直连（已定）
- Postgres / Redis 只允许 `api` 去连
- `web` 需要数据时，一律请求 `/api/*`（把 cookie 原样带过去）

### 6.2 对象存储：第一版也不让 web/浏览器直读（已定）
- 读写对象存储都由 `api` 做
- 浏览器访问文件统一走：`/media/*` → `api`  
  - 线上（R2）：推荐只做 302 跳转，让浏览器直下（别让 api 搬文件）  
  - 本地（MinIO）：可以先流式转发，方便先跑通  
- 细节（key 规则、`/media/*` 安全规则、后续优化）见第 9 章

### 6.3 要不要搞 “internal API”
默认不强制引入新概念：能用 `/api/*` + 鉴权解决的，就别搞 `/internal/*`。

“internal API” 会出现的典型情况（大白话：只给你自己系统内部用，浏览器/外网不该碰到）：
- **运维/一次性动作**：比如“初始化管理员”“跑一次修复脚本”（注意：数据库迁移我们已定用 Job/命令跑，不建议做成 HTTP 接口）
- **定时任务**：比如每天清理过期数据、跑账单对账、发汇总邮件（由 K8s CronJob/独立 worker 调用）
- **只给内部看的接口**：比如 metrics/调试信息（不想让外网扫到）

怎么保证“外网访问不到”（结合我们“对外只有 proxy 一个入口”这个前提）：
- **最简单也最稳**：`proxy` 直接不转发 `/internal/*`（对外一律 404），需要调用的内部任务去直连 `api`（Docker/K8s 内网地址）
- （按你的要求）不额外加“内部口令”，先靠“只在内网能访问 + proxy 对外 404”这两条规则就够用

---

## 7. 登录态与 Cookie（KV → Redis）

保持现有体验：浏览器 cookie 里只放“钥匙”，真实 session 放 Redis。

> 现状（现在项目）：cookie 里是 `userId:token`，真实 session 存在 Cloudflare KV。  
> Docker/K8s 版只是把 KV 换成 Redis，其它逻辑尽量不变。

### 7.1 Cookie 怎么“带着走”（你说你没看懂的那块）
大白话流程：
1) 你登录成功后，`api` 回一个 `Set-Cookie: session=...`
2) 浏览器把 cookie 存起来
3) 以后你访问同一个域名的任何页面/接口，浏览器都会自动带上这颗 cookie
4) `proxy` 转发请求时，这颗 cookie 也会跟着一起到 `web` 或 `api`
5) `api` 收到后用 cookie 去 Redis 查到“真实 session”，就知道你是谁、有什么权限

你可以把它理解成：
- cookie = “门禁卡编号”
- Redis 里的 session = “门禁系统里存的你的资料 + 权限”

### 7.2 cookie 的安全属性（已定）
- `httpOnly: true`：前端 JS 读不到 cookie，更安全（防 XSS 偷 cookie）
- `sameSite: Lax`：同域名应用里基本够用
- `secure`：
  - 本地 `http://localhost:4321`：一般不带（不然浏览器可能不收）
  - 线上：一律带（因为 https 在 proxy/Ingress 终止）
  - 注意：要让 `proxy/Ingress` 把 `x-forwarded-proto: https` 这类头转发正确（细节见第 14 章），不然 api 可能误判“当前不是 https”
- CSRF：第一版先不额外加（同域名 + SameSite=Lax 先够用；要更严后面再加）

### 7.3 Redis 里怎么存 session（替代 KV）
- 你可以理解成：Redis 里会有一条记录（key），里面存 session 的 JSON（value）
- TTL：比如 30 天（现状也是 30 天）

### 7.4 一次性 token（邮箱验证 / 重置密码）
- 放 Redis：用一次就删，防止被重复使用
- TTL 到期自动清理

---

## 8. Redis 的其它用途（限流、版本号、缓存）

### 8.1 限流（KV → Redis）
思路不变：按 IP + 时间窗口计数。

大白话：某个 IP 一分钟内点太多次，就让它稍微等一下。

### 8.2 博客/SEO 的“版本号”（KV → Redis）
你现在的套路是“改了内容就把版本号 +1”，让缓存知道该失效：
- 发布/更新博客 → `blog:version +1`
- 保存 SEO 配置 → `seo:version +1`

Docker/K8s 版继续保留，只是把它们放 Redis。

### 8.3 公开 HTML 缓存（已定：第一版先不做）
已定：第一版先把主链路跑通（登录/后台/博客/上传/支付/聊天），HTML 缓存先不做。

后面真要加，优先用 `proxy` 做（按 URL 缓存）：
- web 返回合适的 `cache-control`
- 失效靠：短 TTL +（可选）发布时 purge

---

## 9. 对象存储与媒体（R2 / MinIO 兼容）

这块要做“兼容层”，大白话就是：我们写一套 S3 读写代码，通过配置切换后端：
- R2：线上默认（S3 兼容 API）
- MinIO：本地/自建（同样 S3 兼容）

### 9.0 重点：别让 `/media/*` 把你服务器流量打爆
你说的担心是对的：如果 `/media/*` 让 `api` 去“拉 R2 的文件再转给浏览器”，那文件越多、图片越大，你的 `api` 就越像一个“搬运工”，很容易顶不住。

所以这里推荐把 `/media/*` 定位成两种模式（按环境选）：
- **推荐（线上 + R2）**：`api` 只做“判断能不能看 + 生成目标地址 + 302 跳转”，文件数据让浏览器直接从 R2 下（你的服务器不搬文件）
- **兜底（本地开发 / MinIO 不对外）**：`api` 才做流式转发（方便本地先跑通）

补一句你刚刚提到的点：  
线上用 302 时，浏览器会先请求一次 `/media/*`，这一步确实会经过 `proxy/api`，但它只拿到一个“跳转地址”，**真正的文件流量不会经过我们的网关**。

建议把现在 R2 的 key 规则当作“统一规范”，无论用 R2 还是 MinIO 都保持不变（改动最小）：
- 草稿正文：`drafts/{blogId}/{lang}.mdx`
- 发布正文：`published/{blogId}/{lang}.mdx`
- 上传文件：`uploads/...`

### 9.1 第一版怎么接（已定）
- 本地：MinIO
- 线上：R2（默认；你要全自建也可以切到 MinIO/S3）
- 浏览器访问文件：仍然访问 `/media/*`，但**线上默认用 302 跳转到 R2（不走 api 搬文件）**
  - 大白话：浏览器先来问你一声“这个文件在哪”，你回它“去 R2 这个地址拿”，然后浏览器自己去下
- `web`：第一版不拿对象存储密钥（更省心）

### 9.2 `/media/*` 的安全规则（要保留）
只允许对外访问 `uploads/` 前缀（防止草稿/正文这种内部内容被人直接下载）。

### 9.3 后续优化（需要再做）
- `api` 返回临时下载链接（比如 5 分钟有效），让浏览器去对象存储直下
- 上 CDN（图片/下载更快）
- 图片处理（压缩/缩略图/webp/avif）
- web 只读直连（只给只读权限、只读公开前缀，比如 `published/`）

---

## 10. Chat WebSocket（多实例 + Redis Pub/Sub）

保持现有前端协议不变（这样前端最少改）：
- `POST /api/agent/ws/session`：拿一次性 `sessionId`
- `GET /api/agent/ws/connect?sessionId=...`：升级 WebSocket

### 10.1 一次性票据（用 Redis）
- TTL：比如 60 秒
- connect 校验成功就立刻删（只用一次）

### 10.2 多实例扩容（已定：第一版就允许）
你已经拍板：第一版就允许 `api` 多实例，所以这块必须一开始就铺好。

做法：用 Redis Pub/Sub（广播/订阅，简单说就是“群发消息”）做同步：
- A 实例收到消息 → 往 Redis 广播一份
- B/C 实例收到广播 → 转发给各自连着的 WebSocket 用户

同时把这两条当作“必须项”：
- `proxy` 必须能正确代理 WebSocket（Upgrade 头、超时别太短）
- 所有 `api` 实例必须连同一个 Redis

### 10.3 聊天记录落库（PG）
继续用“对话列表 + 消息记录”两张表的思路：
- `agent_conversation`
- `agent_message`

---

## 11. Postgres（版本、迁移、初始化管理员、旧数据策略）

### 11.1 PG 版本（已定）
- Postgres：16.x 稳定版

### 11.2 现状：现在项目怎么做迁移（你让我要对齐的部分）
大白话：现在用的是 Cloudflare D1（本质 sqlite），所以迁移是用 wrangler 去 apply：
- 本地迁移：`pnpm db:migrate:local`（等价于跑 `wrangler d1 migrations apply`）
- 线上迁移：`pnpm db:migrate:remote`
- 迁移文件位置：`packages/db/src/db/migrations/*.sql`
- 本地开发默认会先跑迁移再启动（现在 `pnpm dev:web` 就是这种“先迁移、再启动”的流程）

### 11.3 Docker/K8s 版要改成什么（从 D1/sqlite 迁到 PG）
需要做的事情（规划层面先把坑点写清楚）：
1) 把表结构（schema）从“偏 sqlite 的写法”切到 Postgres（比如 true/false、时间、JSON 这些类型要对齐）
2) 重新生成一套 Postgres 版迁移文件（建表/改表脚本；sqlite 的 SQL 不能直接拿来用）
3) 把迁移命令从“wrangler 的 D1 迁移”换成“跑 PG 迁移脚本”的流程（比如 drizzle-kit 或自写 runner）

### 11.4 迁移怎么跑（已定：每次发布只跑一次）
因为第一版就允许多实例，所以 **迁移不能绑在 api 启动里自动跑**（多份 api 同时跑会打架）。

已定做法：
- K8s：用 Job 跑一次迁移（每次发布前/发布过程中跑一次）
- Docker：你手动跑一次迁移（再启动/更新服务）

### 11.5 初始化管理员（已定：第一次部署跑一次）
已定：提供一次性初始化管理员（只在第一次部署/第一次上线用）。

输入参数（环境变量）：
- `INIT_ADMIN_EMAIL`
- `INIT_ADMIN_PASSWORD`

落地方式：
- K8s：`init-admin` Job（在数据库迁移之后跑）
- Docker：提供一条一次性命令（你手动跑一次）

### 11.6 旧数据（已定）
已定：不迁移 D1/sqlite 的旧数据（新库起步，最省事）。

---

## 12. 第三方能力（Google OAuth / Turnstile / Stripe / Resend / OpenAI）

已定规则（大白话）：没配密钥（key）的功能也要能跑，功能代码要有；只是暂时不可用，并给出“未配置”的提示（你想更干净也可以隐藏入口）。

- Google OAuth：保留（没配就不启用）
- Turnstile：可选（没配就不启用）
- Stripe：要开发但可选（没配就禁用计费相关功能/页面提示“未配置”）
- Resend：可选（没配就不发真实邮件；页面/流程要给出“未配置邮件服务”的提示）
- OpenAI：不做额度/次数限制（你接受可能被刷爆账单的风险）

---

## 13. 环境变量（按模块分组）

### 站点基础
- `SITE_URL`：站点对外地址（本地 `http://localhost:4321`；线上是你的真实域名）
- `APP_ENV`：环境（`development` / `production`）
- `INTERNAL_SITE_URL`：web 做 SSR（服务端渲染）时，在“内网”请求 `/api/*` 用的站点地址  
  - Docker：`http://proxy:4321`（web 容器里 `localhost` 指向自己，不是宿主机）  
  - K8s：`http://proxy:4321`（`proxy` 是一个 Service 名，集群里能解析到）  

### 初始化（只在第一次部署用）
- `INIT_ADMIN_EMAIL`
- `INIT_ADMIN_PASSWORD`

### Postgres（只给 api）
- `DATABASE_URL`：例 `postgres://user:pass@db:5432/app`

### Redis（只给 api）
- `REDIS_URL`：例 `redis://redis:6379`

### 对象存储（S3 兼容：R2 或 MinIO，只给 api）
- `S3_ENDPOINT`：MinIO 例 `http://minio:9000`；R2 例 `https://<账号ID>.r2.cloudflarestorage.com`
- `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY`
- `S3_BUCKET`
- `S3_REGION`：MinIO 随便给常见值（如 `us-east-1`）；R2 通常用 `auto`
- `S3_FORCE_PATH_STYLE`（可选）：MinIO 经常需要 `true`；R2 通常 `false` 或不配

### 第三方（可选）
这几组变量你可以都不配，但对应功能也要“有”（只是处于未启用状态），并且要做到两点：
- **应用能正常启动**：没配就别报错、别白屏、别影响主流程
- **提示要友好**：入口可以保留但禁用并提示“未配置”（你想更干净也可以隐藏）；不要直接 500

- Stripe：`STRIPE_SECRET_KEY`、`STRIPE_WEBHOOK_SECRET`、`STRIPE_PUBLISHABLE_KEY`
- Resend：`RESEND_API_KEY`、`EMAIL_FROM`
- OpenAI：`OPENAI_API_KEY`（可选 `OPENAI_API_BASE_URL`、`OPENAI_MODEL`）
- Turnstile：`TURNSTILE_SITE_KEY`、`TURNSTILE_SECRET_KEY`
- Google OAuth：`GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET`

每个第三方“没配变量”时的期望行为（大白话）：
- Stripe：计费/订阅相关入口保留但禁用并提示“未配置 Stripe”（你想更干净也可以隐藏）；webhook 路由可以存在但不处理实际逻辑
- Resend：注册验证/重置密码等“需要发邮件”的地方，提示“未配置邮件服务”；开发环境可以把链接打在日志里方便测试
- OpenAI：AI 相关入口保留但禁用并提示“未配置 OpenAI Key”（你想更干净也可以隐藏）
- Turnstile：没配就不启用验证码校验（或不展示验证码控件）
- Google OAuth：没配就不展示“Google 登录”按钮；相关回调接口返回“未启用”

---

## 14. 部署与发布（同时兼容 Docker + K8s）

这一章只讲“怎么上线不乱”，不讲业务细节。

### 14.1 K8s 入口形态（已定）
- Ingress **只把流量打到 `proxy`**
- 再由 `proxy` 按路径分流到 `web` / `api`
- https 在 **proxy/Ingress** 这一层终止（最常见）

容易踩的坑（跟 cookie 相关）：
- api 在内网看到的可能是 http，但外面用户其实是 https
- 所以 `proxy/Ingress` 要把 `x-forwarded-proto: https` 这类头转发正确，api 才能正确设置/判断 cookie 的 `secure`

### 14.2 发布顺序（已定）
已定：先迁移数据库 → 再发布新版本（不要把迁移绑在 api 启动里）。

- K8s：Job 跑一次数据库迁移（见第 11.4）
- Docker：你手动跑一次数据库迁移（见第 11.4）

第一次部署额外做一次（只做一次）：
- 初始化管理员（见第 11.5）

---

## 15. 运维最小闭环（探活 / 日志 / 备份 / 告警）

你说“运维最小闭环你看着定”，我这里给一个够用、最少折腾的版本。

### 15.1 探活（给 Ingress/K8s 用）
- `GET /health`（web）
- `GET /api/health`（api）

### 15.2 日志
- `proxy` / `web` / `api` 都只打到 stdout（不要写本地文件）
- Docker：先用 `docker logs` 就够
- K8s：先用集群默认日志采集（或云厂商自带日志）

### 15.3 Postgres 备份（自动化，不要靠手工）
- 频率：每天 1 次
- 方式：`pg_dump` + gzip
- 存放：丢到对象存储（比如 `backups/postgres/` 这个前缀）
- 保留：7 天（后面再按成本/合规调整）

> Docker 可以用宿主机 cron 或跑一个备份容器；K8s 用 CronJob 最顺手。

### 15.4 最小告警（别等用户来报修）
- 用一个最简单的存活监控定时请求：
  - `/health`
  - `/api/health`
- 挂了就发通知（飞书/钉钉/邮件随你）

---

## 16. 落地顺序（按这个做最不容易卡）

1) 先把基础服务起起来（proxy/web/api/db/redis/对象存储）
2) 跑一次 Postgres 数据库迁移（把表结构建到最新；K8s Job 跑一次 / Docker 手动跑一次）
3) 第一次部署：跑一次“初始化管理员”（只跑一次）
4) 接 Redis（session / token / 限流先跑通）
5) 接对象存储（先把上传 + `/media/*` 跳转/本地转发跑通）
6) 迁博客正文读写（草稿/发布）
7) 迁 WebSocket Chat（按多实例做：票据 + Pub/Sub + 落库）
8) 最后再做缓存/图片优化/CDN（都是优化项，主链路通了再做）

---

## 17. 最终验收清单（跑完你按这个点点点）

- Auth：注册→验证→登录→退出→忘记密码→重置→再登录
- Teams：建团队→邀请→接受→切换团队→权限校验
- Admin：进 `/admin` → 改 SEO / 改邮件模板 / 发测试邮件（开发环境可只打印）
- Blog：草稿→预览→发布→前台可见（第一版不做 HTML 缓存）
- Media：上传→列表→访问→删除
- Billing（可选）：配了 Stripe 才验 webhook（重放不重复加积分）
- Chat：拿票据→连 WS→发消息→刷新还能看到历史
