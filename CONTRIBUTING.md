# 贡献指南（Contributing）

欢迎向 **观潮 Insight Radar** 提交 Issue 与 Pull Request！为保证项目的数据合规、代码质量与隐私安全，请遵循以下约定。

## 1. 本地开发流程

```bash
git clone https://github.com/LunaChenSun/insight-radar.git
cd insight-radar
npm install
cp .env.example .env.local
npm run demo
```

- 日常界面与功能验证优先使用 `npm run demo`（隔离演示库 `data/demo.db`），避免污染真实采集库。
- 个人/私有自定义信源请写在本地 `config/sources.local.yaml`（已被 `.gitignore` 忽略），不要误提交到 `config/sources.yaml`。

## 2. 提交公开数据源规范

如需向默认清单 `config/sources.yaml` 新增公共信源，必须同时满足：

1. 仅限明确允许公开读取的 RSS / Atom 或合规公开网页，遵守来源站点条款与合理访问频率（`intervalMinutes`）。
2. 经过真实连通性校验（HTTP 200 且内容为有效 XML/RSS/HTML），并合理填写 `publisherGroup`、`category` 和 `sourceWeight`（`0.5–1.5`）。
3. 严禁包含任何带认证凭据的 URL、内网地址或需要绕过登录墙的抓取逻辑。
4. 社交/论坛平台仅允许通过官方授权 API 扩展点接入，凭据一律走环境变量。

## 3. 提交前必跑检查

在提交 PR 之前，请确保以下命令全部通过：

```bash
npm run check:privacy
npm run typecheck
npm test
```

如涉及页面交互、筛选、路由或样式调整，建议同时运行端到端测试：

```bash
npm run test:e2e
```

## 4. 隐私与安全红线

- 严禁提交任何 `.env*`（`.env.example` 除外）、`data/*.db*`、备份文件、私钥、Token 或真实 Webhook URL。
- 如发现安全漏洞，请勿直接公开提交 Issue，请参阅 [SECURITY.md](./SECURITY.md) 的负责任披露流程。
