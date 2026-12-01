# 数据源归属（Data Sources）

这张表是仓库里**唯一**的权威说明：每一类数据只存在于一个数据库中。
此前 `renovation_logs` 和 `site_comments` 各自同时存在于 Supabase 和 Cloudflare D1，
两份副本没有同步机制、并且已经发生漂移（见下方「分叉是怎么产生的」）。

> 最后核对：2026-12-01（基线 commit `7c55db5`）

---

## 归属表

| 数据 | 唯一归属 | 写入方 | 读取方 | 建表脚本 |
|---|---|---|---|---|
| `renovation_logs`（装修日志） | **Cloudflare D1** `sylnice-db` | Worker `POST/PUT/DELETE /api/renovation-logs`（需管理员 JWT） | Worker `GET /api/renovation-logs` → `page.html` | [`migrations/0001_renovation_logs.sql`](../migrations/0001_renovation_logs.sql) |
| `site_comments`（访客留言） | **Cloudflare D1** `sylnice-db` | Worker `POST /api/comments`（匿名） | Worker `GET /api/comments` → `index.html` | [`migrations/0002_site_comments.sql`](../migrations/0002_site_comments.sql) |
| 管理员账号 | **Supabase Auth** | 管理员在 `page.html` / `admin.html` 登录 | Worker 用 JWT 校验写权限 | — |

**规则：任何一张业务表都不允许同时存在于两个数据库。** 需要新增表时，先在归属表里写清楚。

---

## 请求是怎么流的

```
浏览器 (GitHub Pages 静态页)
   │
   ├─ 读日志   GET  /api/renovation-logs ─┐
   ├─ 写日志   POST/PUT/DELETE + Bearer JWT│
   ├─ 读留言   GET  /api/comments          ├─→ Cloudflare Worker ─→ D1 (sylnice-db)
   └─ 提交留言 POST /api/comments          ─┘         │
                                                       └─ 校验管理员 JWT
                                                          → Supabase /auth/v1/user
```

**Supabase 现在只负责一件事：登录。** 它不存任何业务数据。

---

## 为什么这样分

- **装修日志需要管理员身份** → 身份本来就来自 Supabase Auth。与其把账号体系搬到 Worker，
  不如让 Worker 拿 Supabase 签发的 JWT 去 `/auth/v1/user` 校验一次：只要一个
  publishable（等价 anon）key，永远不需要 service_role / secret key，权限边界和原来
  RLS 策略写死的那个管理员 UUID 完全一致。
- **访客留言是匿名的公开内容** → D1 + Worker 简单直接，Worker 是唯一写入者。
- **一份数据只放一个库** → 从此不会再出现「改了一处、另一处没跟上」。

---

## 分叉是怎么产生的（历史）

两个库各自被灌过一次同样的数据，之后就再没同步过：

| | Supabase | D1 |
|---|---|---|
| `renovation_logs` | 10 行，id 完整，`updated_at` 有效 | 10 行，id 完整，**#10 标题不同** |
| `site_comments` | 5 行，**其中 4 行 id = NULL**（表结构损坏） | 5 行，id 自增完整（1, 5, 6, 7, 8） |

具体的分叉点：

- **`renovation_logs` #10**：Supabase 是「倘若这清水不再清」，D1 是「我们在命运的两端 是否有相似的痛感」。
  两边其余 9 行（id、日期、标题）完全一致。D1 的那份**前端从未读取**——`page.html` 和 `admin.html`
  当时直接连 Supabase——所以在 D1 控制台改的标题，网站上永远看不到。这就是「明明改了却没显示」的原因。
- **`site_comments`**：Supabase 那份没有可用的主键（4 行 id 为 NULL），且无人读取。
  D1 那份是 Worker 的实际读写目标。

修复方式不是加同步逻辑，而是让副本消失：现在两张表都只有 D1 一份，写入全部经过 Worker。

---

## 重建步骤

### Cloudflare D1（业务数据）

```bash
# 装修日志
wrangler d1 execute sylnice-db --file migrations/0001_renovation_logs.sql --remote
# 访客留言
wrangler d1 execute sylnice-db --file migrations/0002_site_comments.sql --remote

# 或让 wrangler 跟踪迁移
wrangler d1 migrations apply sylnice-db --remote

# 核对线上表结构是否与脚本一致
wrangler d1 execute sylnice-db --remote \
  --command "SELECT sql FROM sqlite_master WHERE name IN ('renovation_logs','site_comments')"
```

### Supabase（只需要登录账号）

管理员账号在 Supabase Auth 里建好即可，不需要建表。
Worker 用 `wrangler.jsonc` 里的 `vars` 定位并校验它：

| 变量 | 含义 |
|---|---|
| `SUPABASE_URL` | Supabase 项目地址 |
| `SUPABASE_ANON_KEY` | publishable key（等价 anon，仅用于校验 JWT） |
| `ADMIN_USER_ID` | 允许写日志的管理员 UUID，来自 `Authentication -> Users` |

换管理员账号时，改 `wrangler.jsonc` 里的 `ADMIN_USER_ID`，然后重新部署 Worker。

---

## 清理历史副本（可选）

这两条都不是站点运行的前提，只是不留着的隐患：

```bash
# D1：表已经在 D1，不用动
```

```sql
-- Supabase SQL Editor：删掉两张旧副本，见 supabase/ 目录
DROP TABLE IF EXISTS public.renovation_logs;   -- supabase/0001_drop_legacy_renovation_logs.sql
DROP TABLE IF EXISTS public.site_comments;     -- supabase/0002_drop_legacy_site_comments.sql
```

删之前先按脚本里的命令核对 D1 侧数据完整。

---

## 接口与存储的对应关系

| 接口 | 方法 | 存储 | 权限 | 前端是否在用 |
|---|---|---|---|---|
| `/api/renovation-logs` | `GET` | D1 `renovation_logs` | 公开 | ✅ `page.html` 日志列表 |
| `/api/renovation-logs` | `POST` | D1 `renovation_logs` | 管理员 JWT | ✅ `page.html` 发布日志 |
| `/api/renovation-logs` | `PUT` | D1 `renovation_logs` | 管理员 JWT | ✅ `page.html` 保存修改 |
| `/api/renovation-logs` | `DELETE?id=` | D1 `renovation_logs` | 管理员 JWT | ✅ `page.html` 删除 |
| `/api/comments` | `GET` | D1 `site_comments` | 公开 | ✅ `index.html` 留言板 |
| `/api/comments` | `POST` | D1 `site_comments` | 匿名 | ✅ `index.html` 留言板 |
| `/api/health` | `GET` | D1 两张表 | 公开 | ❌ 运维用 |

`/api/health` 现在会标明每类数据的归属：

```json
{ "ok": true, "database": "connected",
  "counts": { "renovation_logs": 10, "site_comments": 5 },
  "stores": { "renovation_logs": "d1", "site_comments": "d1" } }
```

---

## 静态页面与 API 的分工

静态页面部署在 **GitHub Pages**（`https://slynice217.github.io/sylnice/`），
API 部署在 **Cloudflare Worker**（`https://sylnice217.slynice217.workers.dev/api`）。
`index.html` 和 `page.html` 里都硬编码了 Worker 地址，所以 Worker 的 CORS 目前是
`Access-Control-Allow-Origin: *`。

收敛成同域之后，CORS 就可以收紧——这是另一件事，不在本文件范围内。

---

## 时间戳格式

D1 里 2026-10 月灌进来的时间戳是从 Postgres 复制过来的，格式是
`2026-10-25 12:02:12.480799+00`（空格分隔、`+00` 结尾），浏览器无法直接用
`new Date()` 解析。Worker 的 `toIso()` 会把它统一转成 ISO-8601
（`2026-10-25T12:02:12.480799+00:00`）再返回给前端；Worker 自己写入的新记录
一律用 `new Date().toISOString()`。
