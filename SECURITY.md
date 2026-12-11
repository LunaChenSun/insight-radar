# 安全与隐私策略（Security & Privacy Policy）

## 1. 隐私与数据安全边界

**观潮 Insight Radar** 是面向单人或小团队的自托管公开舆情监测工作台。为确保开源仓库与本地持续采集数据严格隔离，请遵循以下安全边界：

1. **运行数据不入库 Git**：
   - 持续采集产生的 SQLite 数据库（`data/opinion.db`、`-wal`、`-shm`）、演示库（`data/demo.db`）、在线备份（`data/backups/`）及导出文件均被 `.gitignore` 屏蔽，**严禁强制提交至 GitHub**。
   - 业务数据库中包含原文摘要、人工标注结论、预警复核备注、保存视图与采集日志，属于本地运行资产，应通过 `npm run backup:db` 在本地或受控加密存储中定期备份。
2. **凭据与私有信源隔离**：
   - 所有令牌与密钥（`ADMIN_TOKEN`、`ALERT_WEBHOOK_URL`、`ALERT_WEBHOOK_SECRET` 及官方 API 凭据）均仅存放在 `.env.local` 或宿主环境变量中，禁止写入源码、YAML 或提交记录。
   - 如需持续增补自定义/内部数据源，请复制 `config/sources.local.example.yaml` 为 `config/sources.local.yaml`（已被 `.gitignore` 忽略）。当该文件存在时，前端来源页的启停、采集间隔与权重修改也会自动写入该本地文件，避免污染公开仓库的 `config/sources.yaml`。
3. **推送前隐私自检**：
   - 每次提交或推送前可运行 `npm run check:privacy`，自动检测是否存在误追踪的 `.env*`、`.db`、`sources.local.yaml`、私钥、硬编码凭据、真实 Webhook 地址或本机绝对路径。

## 2. 内置安全防护机制

- **写接口与公网保护**：
  - 配置 `ADMIN_TOKEN` 后，所有写操作接口均使用 `SHA-256 + timingSafeEqual` 常量时间校验管理令牌（仅接受请求头，禁用 URL 参数传参）。
  - 生产环境开启 `PUBLIC_ACCESS=true` 时，若未设置 `ADMIN_TOKEN` 将直接拒绝启动；开启后由 `middleware.ts` 对页面和 API 强制执行访问鉴权（仅放行 `/api/v1/health`）。
- **SSRF 与 DNS Rebinding 防护**：
  - `lib/collectors/http.ts` 对所有 RSS/HTML 请求强制校验 HTTP/HTTPS 协议、拦截本机与私有 IPv4/IPv6 网段、限制重定向次数（最多 4 次）与响应体积（默认 5 MB），并在无代理模式下固定已校验的 DNS 解析结果以防御 DNS Rebinding。
- **响应脱敏与注入防护**：
  - 来源接口返回前剥离 `configJson`、URL 账号密码及敏感查询参数；日志器（`lib/logger.ts`）对 token、secret、password、cookie、webhookUrl 等字段自动脱敏。
  - CSV 导出（`/api/v1/export` 与标注集导出）采用字段白名单，并对 `= + - @` 开头单元格前置单引号防止表格公式注入。
- **Webhook 签名与重试**：
  - 配置 `ALERT_WEBHOOK_SECRET` 后，推送请求附带 `x-insight-radar-signature: sha256=<hex>`（HMAC-SHA256），接收端应验签并做好幂等处理。
- **HTTP 安全响应头**：
  - `next.config.ts` 已禁用 `X-Powered-By` 并配置 `X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、`Referrer-Policy` 与 `Permissions-Policy`。

## 3. 生产自托管建议

- 仅建议监听 `127.0.0.1`，通过启用 HTTPS 的反向代理（如 Nginx / Caddy / Cloudflare Tunnel）对外暴露，并同时启用 `PUBLIC_ACCESS=true` 与 32 字节以上强随机 `ADMIN_TOKEN`。
- 定期运行 `npm run backup:db` 生成一致性快照，并将 `data/backups/` 同步至受权限控制或加密的外部存储。
- 严格遵守目标公开站点的服务条款、频率限制及适用法律法规；社交/论坛平台仅在获得官方 API 合法授权后接入。

## 4. 安全漏洞反馈

如果您发现了安全漏洞或隐私风险，请勿直接在公开 Issue 中披露利用细节，请通过 GitHub Security Advisories（Private Vulnerability Reporting）联系仓库维护者，我们将在核实后尽快修复并发布说明。
