# Lamboo Trust、QA、安全与 Evals

第四阶段把原有 Deliverable Manifest、验收报告、ToolRun、模型网关记录、审批、Skill/Plugin 安全审计和真实需求回归收敛到同一个 Trust Gate。任何自然语言声明都不能替代这套门禁。

## 统一链路

```text
MissionPlan
  -> Tool / Model / Worker execution
  -> hash-chained Execution Trace
  -> Deliverable Manifest + provider receipts
  -> deterministic Evidence Verifier
  -> automatic Grader
  -> permission + secret + plugin security checks
  -> Mission Trust Gate
  -> release regressions
  -> Shadow
  -> Canary
  -> production release
```

## Evidence Verifier

`lamboo.evidence-verifier.v1` 验证以下事实：

- 独立验收报告已经通过；
- Deliverable Manifest 完整且所有交付项均为 `verified`；
- 文件非空，内容、来源和 Manifest 条件满足；
- Capability 具有真实、校验通过的 ToolRun；
- 外部写操作具有 durable/provider receipt；
- Execution Trace 哈希链未被篡改。

缺少任何阻塞证据时只能是 `rejected`，不能显示“已完成”。

## Trace

`lamboo.execution-trace.v1` 将 Mission 事件、ToolRun 和 Model Gateway 调用投影为同一条按时间排序的哈希链。Trace 只保留必要的运行摘要、Prompt 版本、模型路由、预算、ToolRun、回执和 Evidence 引用，不复制完整业务输入和工具输出。

每个 Trace 事件记录 `previousHash` 与自身 `hash`，根摘要保存在 `rootHash`。Trace 进入存储前会按字段名和凭证格式双重脱敏。

## 自动 Grader

`lamboo.auto-grader.v1` 是确定性评分器，不允许由执行 Agent 自己写一句“验收通过”代替。当前评分维度：

- Evidence：50%
- Trace：20%
- Security/Permission：20%
- Regression：10%

默认至少 90 分，并且以下硬失败会直接阻止完成或发布：Evidence 未通过、Trace 被篡改、发现凭证明文、权限策略阻断、发布回归失败。

## 沙箱、权限与审批

`lamboo.permission-decision.v1` 统一处理 Tool/Plugin 权限：

- 读权限可以按策略授权；
- 中风险写操作在 `request` 模式下需要审批；
- `shell_exec`、`native_binary`、`browser_automation`、`filesystem_write` 等高风险权限始终需要显式审批；
- `payment_write`、`filesystem_delete`、`account_automation`、`secret_read` 为关键风险，不能被“全权限”模式静默绕过；
- 文件路径必须位于工作包声明的 `allowedRoots` 内；
- Plugin 安全审计未通过时 Tool 不能执行。

审批记录要包含范围、权限和记录 ID。审批不是永久万能令牌。

## Secret Redaction

本地安全存储继续把正式凭证替换为 Secret Ref。除此之外，Trace、日志和模型上下文还会识别并脱敏 Bearer、Vercel、常见 Provider、OAuth Token 和 Private Key 形态。审计产物只记录发现位置和类型，不复制凭证内容。

## Plugin 安全审计

发布门禁复用 Skill Runtime 和 Plugin SDK/Registry 的生产审计：签名、摘要、来源锁定、权限、审批、隔离安装、Smoke Test、安装记录和回滚元数据缺一不可。市场可见、已下载或 Manifest 存在都不等于生产可用。

## 真实需求集

[`validation/real-user-demand-set.json`](../validation/real-user-demand-set.json) 是版本化老板需求合同，覆盖直接问答、原 Mission 续跑、文档读取、实时研究、本地应用、部署、邮件、支付、插件获取、SSRF、长任务恢复、Secret 和假完成防护。

每一条需求都声明期望结果、必要证据和不可破坏的不变量。允许的结果只有真实完成，或带精确理由的 `needs_config`、`approval_required`、`blocked`。

## Shadow 与 Canary

`lamboo.shadow-canary.v1` 比较当前发布基线和候选版本的：成功率、假成功率、状态冲突、Secret 泄露、延迟和成本。

- Shadow 必须禁止外部写操作；
- 候选版本不得降低诚实阻塞能力；
- 假成功、状态冲突或 Secret 泄露超过阈值立即失败；
- Shadow 通过后才允许小流量 Canary；Canary 失败则停止放量并保留报告。

## 命令

```bash
npm run check:trust-kernel
npm run trust:release-gate
```

第二条命令会运行真实需求、平台安全、Secret、Mission 可靠性、Durable Execution、Mission Intelligence、Universal Runtime 和 Plugin 安全回归，生成忽略提交的 `validation/runs/trust-release-gate-latest.json`。
