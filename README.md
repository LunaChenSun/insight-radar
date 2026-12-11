# 观潮 Insight Radar

[![CI](https://github.com/LunaChenSun/insight-radar/actions/workflows/ci.yml/badge.svg)](https://github.com/LunaChenSun/insight-radar/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

观潮是一个基于 Next.js 的自托管公开舆情监测工作台，面向单人或小团队的信息监测与分析人员。项目从公开 RSS 或公开网页持续采集信息，自动完成清洗、去重、话题匹配、可解释中文情感分析、增量事件聚类、议题聚合、热度计算与异常预警，并提供人工标注评估、预警复核结论、保存视图、CSV 导出、来源在线管理与全局深色模式。

> **数据边界**：当前真实数据来源为公开新闻与媒体 RSS/网页；社交/论坛平台仅保留官方 API 扩展点，需自行取得合法授权并实现适配器后接入，绝不以网页抓取或模拟数据冒充。

**技术栈**：Next.js 15 App Router · React 19 · TypeScript · Tailwind CSS · Recharts · SQLite（`better-sqlite3` + Drizzle ORM）· Vitest · Playwright

---

## 功能与页面

| 路由 | 功能说明 |
| --- | --- |
| `/` | 核心 KPI 指标卡、可点击明细入口、热点事件榜单、热点议题簇速览、传播趋势、情感与来源分布、最新预警、可折叠组合筛选与视图快照 |
| `/items` | 筛选范围内的有效信息明细、5 列快捷筛选、负面视角、原文外链、所属事件入口、分页加载与 CSV 导出 |
| `/stories` | 在事件之上按共同关键词聚合议题簇，支持「全部议题 / 仅看多事件议题」切换、关键词搜索、加载更多与 CSV 导出 |
| `/events/:id` | 事件核心指标、热度四维构成、历史趋势、情感与来源分布、关联条目、情感证据词与聚类相似度解释 |
| `/labels` | 人工标注评估工作台：支持事件对/议题对候选标注、快捷键 `1/2/3`、备注记录、标注集导出与阈值 Precision/Recall/F1 评估 |
| `/topics` | 推荐模板、话题新建/编辑/启停/删除、包含/排除词、平台地域约束、真实数据实时预览与存量重处理 |
| `/alerts` | 预警筛选（状态/级别/复核结论）、触发解释、确认与复核结论（确认有效/误报/需跟进）、规则配置、冷却、Webhook 测试与 CSV 导出 |
| `/sources` | 按独立信源组分组展示、分类/权重/频率在线编辑与启停、连接测试、健康状态、采集记录与手动触发采集 |
| `/api/v1/health` | 数据库连通性、数据健康状态与调度器运行状态检查 |
| `/api/v1/export` | 按当前筛选全量翻页导出信息/预警/议题的 UTF-8 BOM CSV（含公式注入防护） |

此外，顶栏内置浅色/深色主题切换（持久化至浏览器 `localStorage` 并做首屏防闪烁处理）；移动端提供底部 5 栏导航与「更多模块」抽屉适配。

---

## 快速开始

### 1. 环境准备

要求 **Node.js `>=20.0.0`**（推荐使用 **Node.js 24**）：

```bash
node --version
npm --version
```

`better-sqlite3` 为原生模块，`package.json` 已配置 `postinstall: npm rebuild better-sqlite3`，切换 Node 版本或安装依赖时会自动编译适配。若当前平台无预编译包，请先安装对应操作系统的 C/C++ 编译工具链后重新运行 `npm install`。

### 2. 安装依赖与初始化环境配置

```bash
git clone https://github.com/LunaChenSun/insight-radar.git
cd insight-radar
npm install
cp .env.example .env.local
```

> 请勿将 `.env.local` 提交到 Git（已由 `.gitignore` 屏蔽）。

### 3. 启动演示模式（推荐首次体验）

```bash
npm run demo
```

默认访问 <http://127.0.0.1:3000>。演示模式使用完全隔离的 `data/demo.db` 和固定种子数据，不会发起外网采集，也不会影响真实业务库。

### 4. 启动真实监测环境

```bash
# 开发模式
npm run dev

# 或生产模式
npm run build
npm run start
```

首次启动会自动执行 Drizzle 数据库迁移、同步数据源配置并初始化默认预警规则。若仅需检查空系统，可在 `.env.local` 中设置 `COLLECT_ENABLED=false`。

健康检查：

```bash
curl http://127.0.0.1:3000/api/v1/health
```

---

## 持续数据采集、增补与隐私安全

本项目的核心运行方式是**代码托管在 GitHub，数据在本地或自托管服务器持续增量采集与演进**。为避免持续数据增长污染仓库或泄漏隐私，项目内置了以下隔离与运维机制：

### 1. 代码仓库与运行数据严格隔离

以下目录与文件均已被 `.gitignore` 强制排除，**永远不会随代码上传至 GitHub**：

| 本地路径 | 用途 | 隔离原因 |
| --- | --- | --- |
| `data/*`（仅保留 `data/.gitkeep`） | 持续增长的 `opinion.db`、`-wal`/`-shm`、演示库与在线备份 | 防止业务数据、标注备注与二进制库膨胀泄漏 |
| `.env` / `.env.*`（仅保留 `.env.example`） | `ADMIN_TOKEN`、Webhook、代理、官方 API 凭据 | 防止密钥与内部地址泄漏 |
| `config/sources.local.yaml` | 本地增补的私有/自定义数据源与在线配置覆盖 | 持续增补信源时不污染 Git 跟踪的 `config/sources.yaml` |

### 2. 持续补充数据的两种方式

- **方式 A：服务常驻内置调度（推荐）**
  - 应用启动后，`instrumentation.ts` 自动启动进程内调度器（`lib/jobs/scheduler.ts`）：
    - 每 **5 分钟** 检查已到期数据源（按各来源 `intervalMinutes` 节流）并执行采集；
    - 每 **5 分钟** 刷新近 7 天事件热度、重建议题簇、重试失败 Webhook 并扫描预警；
    - 每日 **03:17** 自动执行留存维护（清理超出 `DATA_RETENTION_DAYS` 的旧数据与超出 `MAX_ARTICLE_AGE_DAYS` 的过期旧稿）。
- **方式 B：外部定时任务按需采集（适合轻量/低功耗部署）**
  - 所有 CLI 脚本均会自动加载 `.env.local` / `.env`（优先尊重 shell 显式传入的环境变量），可直接接入 Linux `cron`、`systemd timer` 或 Windows 任务计划程序：

```bash
# 单次执行：采集全部启用来源 + 刷新热度 + 重建议题 + 扫描预警
npm run collect:once

# 单次执行：过期数据留存清理与统计刷新
npm run maintenance:once

# 在线热备份 SQLite 数据库（服务运行期间安全执行，自动完整性校验并保留最近 14 份）
npm run backup:db
```

### 3. 持续扩展自定义/私有数据源（不脏 Git 仓库）

默认公开信源位于受 Git 跟踪的 `config/sources.yaml`。当您需要持续新增自定义信源、行业 RSS 或调整来源权重/采集间隔时，推荐采用本地覆盖文件：

```bash
cp config/sources.local.example.yaml config/sources.local.yaml
```

- 启动或采集时，系统会自动读取 `config/sources.yaml` 并与 `config/sources.local.yaml` 按 `id` 合并（同 `id` 覆盖、新 `id` 追加）。
- 当 `config/sources.local.yaml` 存在时，在 `/sources` 页面在线调整启停、采集间隔、权重或分类也会自动写回该本地文件，保持 Git 工作区干净，拉取代码更新零冲突。

### 4. 在线安全备份与恢复

由于 `data/` 不上传 GitHub，持续积累的业务数据请务必定期通过在线备份保护：

```bash
# 生成带时间戳的一致性快照至 data/backups/（默认保留最近 14 份）
npm run backup:db

# 自定义保留份数或备份输出目录
npx tsx scripts/backup-db.ts --keep 30 --out /path/to/external-backups
```

- `npm run backup:db` 使用 SQLite 原生在线 `backup()` API，可在 WAL 模式持续采集期间安全运行，并在备份后自动执行 `PRAGMA quick_check` 校验完整性。
- 恢复时先停止服务，将目标备份文件覆盖为 `data/opinion.db` 并删除旧的 `opinion.db-wal` / `opinion.db-shm`，重新启动后访问 `/api/v1/health` 验证即可。

### 5. 推送前隐私自检

每次 `git push` 前建议运行内置隐私与密钥扫描：

```bash
npm run check:privacy
```

该检查也会在 GitHub Actions CI 中自动执行，拦截任何误纳入的 `.env*`、SQLite 文件、`config/sources.local.yaml`、私钥、硬编码令牌、真实 Webhook 地址或本机绝对路径。完整安全模型与公网部署建议请参阅 [SECURITY.md](./SECURITY.md)。

---

## 真实数据与演示数据边界

| 维度 | 真实模式 | 演示模式 |
| --- | --- | --- |
| 默认数据库 | `data/opinion.db` | `data/demo.db` |
| 启动命令 | `npm run dev` / `npm run start` | `npm run demo` |
| 数据来源 | `config/sources.yaml` + 可选 `config/sources.local.yaml` | 固定隔离种子（重复执行不叠加） |
| 页面状态 | `healthy` / `empty` / `stale` / `partial` | `DEMO 演示数据` |
| 定时调度 | 自动采集、分析、维护与预警扫描 | 禁用真实采集与自动预警扫描 |

---

## 常用命令

| 命令 | 说明 |
| --- | --- |
| `npm run dev` | 初始化数据库并启动开发服务（默认端口 3000） |
| `npm run build` | 初始化数据库并构建生产产物 |
| `npm run start` | 启动生产构建 |
| `npm run demo` | 重建演示数据库并启动演示服务 |
| `npm run seed:demo` | 仅重建演示库，不启动服务 |
| `npm run collect:once` | 执行单次全量启用源采集、热度刷新、议题重建与预警扫描 |
| `npm run maintenance:once` | 执行单次留存清理、旧稿过滤与指标刷新 |
| `npm run backup:db` | 在线热备份真实 SQLite 数据库并做完整性校验 |
| `npm run check:privacy` | 扫描待提交文件，防止敏感配置、数据库或本机路径泄漏 |
| `npm run clean:db` | 清洗历史残缺实体与停用词、刷新地域并重建议题/标注候选 |
| `npm run audit:clusters` | 只读分析当前真实数据的聚类相似度分布 |
| `npm run rebuild:stories` | 按近 7 天事件重建议题聚合层 |
| `npm run generate:labels` | 幂等生成待人工标注的事件对/议题对候选（不预置结论） |
| `npm run evaluate:labels` | 根据已标注样本输出相似度阈值评估报告 |
| `npm run recluster` | 对真实库执行离线全量重聚类（执行前请先停服并备份） |
| `npm run typecheck` | TypeScript 类型检查（`tsc --noEmit`） |
| `npm test` | 运行 Vitest 单元、算法与 SQLite 集成测试 |
| `npm run test:e2e` | 运行 Playwright 桌面与移动端视口端到端测试 |
| `npm run db:generate` | 根据 Drizzle schema 生成新迁移 |

---

## 环境变量说明

完整模板见 [`.env.example`](./.env.example)。

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `HOST` / `PORT` | `127.0.0.1` / `3000` | 服务监听地址与端口 |
| `NEXT_DIST_DIR` | `.next` | Next.js 构建目录（`build` 与 `start` 须一致） |
| `DATABASE_URL` | `file:./data/opinion.db` | SQLite 文件路径；演示模式固定为 `file:./data/demo.db` |
| `SOURCES_LOCAL_PATH` | `config/sources.local.yaml` | 可选本地自定义信源覆盖文件路径 |
| `APP_TIMEZONE` / `NEXT_PUBLIC_APP_TIMEZONE` | `Asia/Shanghai` | 前后端统一业务时区，两者必须保持一致 |
| `COLLECT_ENABLED` | `true` | 是否启用定时采集（不影响手动触发） |
| `ALERT_SCAN_ENABLED` | `true` | 是否启用定时预警扫描 |
| `MAX_ARTICLE_AGE_DAYS` | `30` | 发布时间超过该天数的旧稿标记为 `filtered`（1–3650） |
| `DATA_RETENTION_DAYS` | `90` | 数据保留天数（7–3650） |
| `PUBLIC_ACCESS` | `false` | 设为 `true` 且生产模式时强制要求 `ADMIN_TOKEN`，并启用全局鉴权 |
| `ADMIN_TOKEN` | 空 | 写操作管理令牌（支持 `x-admin-token`、`Bearer` 或 Basic Auth `admin:<token>`） |
| `ALERT_WEBHOOK_URL` | 空 | 预警接收端 HTTP(S) Webhook 地址 |
| `ALERT_WEBHOOK_SECRET` | 空 | 可选 HMAC-SHA256 签名密钥，推送附带 `x-insight-radar-signature: sha256=<hex>` |
| `HTTP_PROXY` / `HTTPS_PROXY` / `NO_PROXY` | 空 | 采集器网络代理配置 |
| `LOG_LEVEL` | `info` | Pino 日志级别（自动脱敏敏感字段） |
| `LLM_ENABLED` | `false` | 预留开关（当前管线未接入大模型） |
| `DEMO_MODE` | `false` | 演示模式开关（`npm run demo` 自动注入） |

---

## Webhook 预警与验签

1. 在 `.env.local` 配置 `ALERT_WEBHOOK_URL` 与可选的 `ALERT_WEBHOOK_SECRET` 并重启服务。
2. 在 `/alerts` 页面为规则开启 Webhook，可通过「测试通知」验证连通性。
3. 接收端将收到 `POST` JSON（`type` 为 `insight_radar.alert` 或 `insight_radar.test`），请求超时 10 秒，返回 2xx 视为投递成功。
4. 若配置了 `ALERT_WEBHOOK_SECRET`，请求头包含 `x-insight-radar-signature: sha256=<hmac_hex>`；投递失败时调度器会自动按指数退避策略重试（最多 5 次），结果记录在 `notification_deliveries` 表中。

---

## 测试与验收

```bash
# 隐私自检 + 类型检查 + 单元与集成测试
npm run check:privacy
npm run typecheck
npm test

# 首次运行 E2E 前安装 Chromium
npx playwright install chromium
npm run test:e2e
```

Playwright 会自动以隔离演示库与独立构建目录拉起 `127.0.0.1:3100` 完成桌面与移动端全路由验收，不会污染真实业务数据库。

---

## 核心算法与已知边界

- **去重**：来源外部 ID + 规范化 URL + 内容哈希精确去重，辅以 64 位 SimHash（汉明距离 `<=3` 且标题相似度 `>=0.65`）近重复识别。
- **情感分析**：可解释中文词典法（正负词 + 否定翻转 + 程度修饰 + `tanh` 映射），输出完整证据词与贡献度，不代表人工核实结论。
- **增量聚类与议题聚合**：标题相似度（0.55）+ 正文 TF-IDF 余弦（0.35）+ 时间衰减（0.10），默认阈值 `0.68` 且至少 1 个共同关键词；议题层在事件之上聚合碎片报道。
- **热度评估**：条目活跃（40%）+ 独立信源组广度（25%，按 `publisherGroup` 去重并结合 `sourceWeight`）+ 平台覆盖（20%）+ 时间衰减（15%），归一化至 0–100。
- **部署边界**：SQLite 与进程内调度器面向单实例自托管部署；如需多实例水平扩容，建议替换为共享数据库与外部任务队列。

---

## 贡献与开源协议

- 欢迎阅读 [CONTRIBUTING.md](./CONTRIBUTING.md) 参与开发与公共信源贡献。
- 安全与隐私策略详见 [SECURITY.md](./SECURITY.md)。
- 本项目基于 [MIT License](./LICENSE) 开源。
