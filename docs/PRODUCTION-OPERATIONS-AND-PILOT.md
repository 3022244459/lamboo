# Lamboo 生产运营内核与试点门禁

## 第六阶段目标

前五阶段证明 Mission、执行、上下文、QA、安全和行业闭环的工程协议成立。第六阶段不把“回归全绿”误写成“已经可以对客户开放”，而是增加独立的生产证据层：

```text
工程发布门禁
  -> Provider 生产就绪审计
  -> 外部操作 Durable Receipt 审计
  -> 租户隔离审计
  -> 真实 Mission 样本与恢复指标
  -> 行业覆盖与持续运行时间
  -> Production Pilot Gate
```

实现位于 `packages/production-operations-kernel`，协议为：

- `lamboo.provider-production-readiness.v1`
- `lamboo.external-receipt-audit.v1`
- `lamboo.tenant-isolation-audit.v1`
- `lamboo.production-pilot-gate.v1`
- `lamboo.production-operations.v1`
- `lamboo.provider-operation-evidence.v1`
- `lamboo.provider-reconciliation.v1`
- `lamboo.industry-production-loop.v1`
- `lamboo.production-rollout-gate.v1`

## 真实 Provider 操作与恢复

GitHub、Gmail、Google Drive、Google Calendar、Figma 和 Canva 现在使用版本化 Provider 包进入同一个 Runtime。Google Calendar 支持官方 OAuth、只读账号预检、日程读取和带幂等标记的事件创建。

所有真实 Provider 输出先经过 `packages/provider-operation-runtime` 归一化。外部写成功时必须提取服务商回执；服务商可能已经执行、但本地没拿到回执时，Receipt 进入 `unknown`，由 `/api/production/reconcile` 按 Provider 的只读查询策略对账：

- Gmail：按确定性 `Message-ID` 查询。
- GitHub：按写入 Issue 正文的幂等标记查询。
- Google Calendar：按事件私有扩展字段的幂等摘要查询。
- 没有安全只读查询策略的 Provider：保持人工对账，禁止自动重试。

只有对账确认服务商存在该操作后，原 Mission 才从相同检查点继续；确认不存在时才允许复用原幂等键重试。

## 三个 Industry Pack 的最小生产闭环

只生成报告的 `industry_scenario_delivery` 仍可用于只读场景；需要真实外部动作时必须使用 `industry_production_loop`：

| Industry Pack | 真实数据源 | 分析 | 真实写操作 |
|---|---|---|---|
| Commerce | Google Workspace 已授权客服邮箱 | 客服风险队列 | 已授权企业 Webhook；内部试点可显式选择 Gmail 仅发当前连接账号本人 |
| Factory | 本地真实 Excel/PDF/Word/PPT | 订单/异常分析 | 已授权企业 Webhook；内部试点可显式选择 Gmail 仅发当前连接账号本人 |
| Service | Google Workspace 已授权日程 | 预约跟进分析 | Google Workspace 创建跟进事件 |

统一执行顺序是：

```text
Source ToolRun
  -> Industry Scenario ToolRun
  -> Provider Write ToolRun + Durable Receipt
  -> Independent QA
```

任何一步缺失、跨租户、使用 mock、外部写没有 `providerReceiptId`，都会把完成声明锁死。计划接口为：

```text
POST /api/industry-packs/production-loop/plan
```

接口只为当前工作区已绑定的 Industry Pack 生成计划，不能从请求体越权切换行业版本。

Commerce 与 Factory 的 Gmail 回退不是默认客户交付通道，只用于老板明确批准的内部试点；收件人必须是当前已连接 Google 账号本人。正式客户任务仍应使用已授权企业 Webhook、工单或消息渠道。

## Provider 进入真实试点的条件

一个插件出现在市场、安装完成或配置字段存在，都不等于可以进入真实客户任务。外部 Provider 必须同时满足：

1. Capability Production Readiness 审计通过。
2. 存在 `real` Adapter，不是 mock-only。
3. 当前工作区完成官方账号连接或凭证配置。
4. 连接状态已经验证。
5. 七天内至少有一次真实联系服务商的成功 Smoke Test。

缺少连接时返回 `needs_config`；有连接但没有真实探测时返回 `needs_verification`；只有以上证据齐全才计入 `readyExternalProviders`。

## 外部写操作证据

发送邮件、更新 CRM、创建工单、发布、部署、支付等操作必须具有：

- 稳定 `idempotencyKey`
- Durable Receipt
- 服务商返回的 `providerReceiptId`
- 通过验证的输出结构
- 当前账号、工作区或组织租户范围

同一个幂等键如果出现两个不同服务商回执，门禁返回 `EXTERNAL_WRITE_IDEMPOTENCY_CONFLICT`。超时后无法确认服务商状态时，Receipt 进入 `unknown`，任务必须 `needs_reconciliation`，不能自动重试或宣称完成。

## 三档门禁

| 档位 | Mission 样本 | 真实 Provider Mission | 外部 Provider | 企业数 | 连续运行 |
|---|---:|---:|---:|---:|---:|
| internal | 12 | 3 | 1 | 1 | 24 小时 |
| pilot | 30 | 9 | 3 | 3 | 168 小时 |
| production | 1000 | 300 | 5 | 10 | 720 小时 |

所有档位还要求：

- 假完成率为 0
- 状态冲突率为 0
- Secret 泄漏为 0
- 至少存在一次恢复演练，恢复成功率不低于 99%
- 外部写操作回执覆盖率为 100%
- Commerce、Manufacturing、Local Service 均有真实 Provider 闭环
- 租户隔离审计通过

## API

```text
GET /api/production/operations?profile=pilot
GET /api/production/pilot-gate?profile=pilot
POST /api/production/reconcile
POST /api/industry-packs/production-loop/plan
```

接口始终返回当前真实状态。门禁未通过时仍返回报告，但 `status` 是 `blocked`，并给出没有通过的证据项。它不会因为工程测试通过而自动改变为生产可用。

`Production Rollout Gate` 比 Pilot Gate 更严格，另外要求 RBAC/跨租户拒绝、凭证轮换演练、持久队列/Checkpoint/并发/死信、日志告警、备份恢复，以及绑定 Git 提交并带 SHA-256 的桌面安装包、崩溃恢复和升级路径证据。缺任一项时 `publicReleaseAllowed` 必须为 `false`。

## 验收

```bash
npm run check:production-operations
npm run smoke:industry-production-live
npm run trust:release-gate
```

真实行业验收脚本会先验证当前 Google Workspace 连接，再运行三条受控闭环。运行范围固定为：

- Commerce 仅向当前已连接账号本人投递合成测试邮件。
- Factory 仅解析本地合成 XLSX，并向当前已连接账号本人投递异常通知。
- Service 仅创建合成临时日历事件，读回验证后立即删除。
- 中途失败时不盲目重跑外部写操作；使用 Durable Receipt 和 `--resume-failed-run` 从原 Mission 恢复。

只做 OAuth 预检而不产生外部写入：

```bash
node scripts/industry-production-loop-live-smoke.js --preflight-only
```

macOS Apple Silicon 内部试点包：

```bash
npm run desktop:pack
node scripts/desktop-pack-smoke-check.js
npm run desktop:dist:mac
hdiutil verify dist-desktop/lamboo-0.1.4-arm64.dmg
```

`desktop:pack` 和 `desktop:dist:mac` 是本地未公证验收包，不自动使用开发者证书。`desktop:release` 才是正式发布入口，必须来自干净的 Git 提交，并继续通过签名、公证、安装、升级和崩溃恢复验收，才能作为对外下载包。

当前桌面包使用 ASAR，并把浏览器端 Pixi/Rive 与构建期图标库留在开发依赖中；可变数据、Checkpoint、交付物和临时文件全部写入 macOS `userData`，不再修改安装目录。真实桌面验收必须至少证明：首次启动成功、主动终止 Local Runtime 后自动恢复、整应用退出再启动成功、设备 ID 保持不变。

正式 macOS 发布还必须具备：

- `Developer ID Application` 证书（Keychain 或 `CSC_LINK`）。
- 一组完整 Apple 公证凭证：App Store Connect API Key、Apple ID 专用密码，或 `APPLE_KEYCHAIN_PROFILE`。
- `codesign --verify --deep --strict` 通过。
- `spctl --type execute` Gatekeeper 评估通过。
- `xcrun stapler validate` 公证票据通过。
- DMG 校验、安装、升级、重启和崩溃恢复证据全部通过。

`desktop:release` 会强制签名和公证；凭证或 `Developer ID Application` 缺失时直接失败，绝不会生成可公开下载但未签名的“正式包”。凭证只能放在 Keychain/CI Secret 中，不写进仓库或聊天。

版本化需求集位于 `validation/production-pilot-demand-set.json`，覆盖未连接 Provider、未探测 Provider、无回执外部写、幂等冲突、歧义操作、跨租户记录、恢复证据和三个行业真实试点门禁。
