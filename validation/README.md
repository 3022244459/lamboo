# lamboo 产品验证与发布门禁

这个目录保存 lamboo 正常研发过程使用的可复现验证工具。它检查多 Agent 协作、Skill Runtime、外部 Provider、企业连接器、QA 返工、审批门禁和交付物协议，避免出现“状态显示完成，但没有真实执行或交付物”的情况。

## 验证链路

```text
老板目标
  -> CEO MissionPlan
  -> 从 19 个 Agent Identity 中按能力动态选人
  -> AgentTeams / HiClaw 协作
  -> Skill Runtime 执行
  -> 独立 QA
  -> Deliverable Manifest
  -> 客户跟进与审计
```

可复现用例覆盖三种基础状态：

| 用例 | 期望结果 | 检查重点 |
| --- | --- | --- |
| `complaint-success` | `completed` | 正常协作和真实交付物 |
| `complaint-rework` | `completed_after_rework` | QA 拒绝、返工和重新验收 |
| `complaint-approval-blocked` | `approval_required` | 高风险写操作在审批前停止 |

这些用例使用合成数据，只用于回归测试。真实 AgentTeams、阿里云和企业连接器状态仅以对应 Provider 的脱敏运行记录为准；缺少凭证时必须返回 `needs_config` 或 `blocked`。

## 常用命令

在 Node.js 20 或更新版本中运行：

```bash
npm run validation:preflight
npm run validation:replay:all
npm run validation:verify
npm run validation:secret-scan
```

- `preflight`：检查运行依赖、HiClaw、MCP、Skill 注册和敏感信息。
- `replay:all`：重新运行三类基础状态并检查不变量。
- `verify`：核对文件摘要、QA、运行时、Provider、连接器和业务指标记录。
- `secret-scan`：扫描当前工作树和可达 Git 对象，报告只保存脱敏结果。

任一真实运行条件缺失时，命令应以非零状态结束，不允许改成模拟通过。

## macOS 本地运行

1. 安装 Node.js 20+、Docker Desktop、Python 3 和 Poppler。
2. 执行 `npm ci`。
3. 从 `.env.example` 创建 `.env`。
4. 启动 HiClaw v1.1.2；当前锁定版本为 `v1.1.2@a99457830fafb99c991bdb666aa8a1eef2f83b12`。
5. 执行 `npm run validation:hiclaw:configure`，把运行凭证写入被 Git 忽略且权限为 `0600` 的 `data/runtime/`。
6. 执行 `npm run validation:agentteams:live` 创建 Mission。需要人工审批时，检查计划后使用命令返回的 Mission ID 继续：

   ```bash
   npm run validation:agentteams:live -- --mission-id <mission-id> --approve
   ```

`--approve` 只记录当前合成用例的负责人确认，不代表任何外部财务授权。

## Provider 与企业连接器

当前包含三个阿里云 Provider 适配器：

- `alibabacloud-sls-query`
- `alibabacloud-tablestore-agent-storage`
- `alibabacloud-iqs-search`

配置方式见 [`docs/live-provider-setup.md`](../docs/live-provider-setup.md)。真实调用检查：

```bash
npm run validation:alibaba:live
npm run validation:connector:live
```

企业连接器使用 HMAC 签名、时间戳、nonce 和幂等键。运行记录只保存状态、延迟、请求摘要和 Provider Request ID，不保存 URL、Token、Secret 或消息正文。

## 运行记录

| 内容 | 路径 |
| --- | --- |
| Agent Identity Catalog | `validation/agentteams/identities/identity-catalog.json` |
| 本地回放产物 | `validation/runs/`（生成文件，Git 忽略） |
| AgentTeams 运行记录 | `validation/evidence/agentteams-live.json` |
| 阿里云 Provider 记录 | `validation/evidence/alibaba-cloud-skills.json` |
| 企业连接器记录 | `validation/evidence/enterprise-connector.json` |
| 业务价值测量 | `validation/evidence/business-value.json` |
| 预检与发布门禁 | `validation/reports/` |

## 数据与安全

- 合成用例不包含真实客户凭证或个人信息。
- `.env`、客户上传、OAuth Token、连接字符串和原始 Provider 响应不得提交。
- 外部写操作必须遵守审批和审计策略。
- Git 历史是代码来源、日期和作者信息的依据。
- Apache-2.0、第三方依赖和托管服务边界记录在仓库根目录。
