# Lamboo AgentTeams Adapter

## 1. 定位

AgentTeams Adapter 是 Lamboo 产品链路中的协同执行边界。它把当前 MissionPlan 动态选出的岗位映射到外部团队运行时，同时保留 Lamboo 的任务、权限和验收真相。

```text
老板自然语言需求
  -> Lamboo CEO / MissionPlan
  -> Work Package DAG
  -> Staffing Engine 从现有组织岗位中动态选人
  -> AgentTeams Adapter
  -> HiClaw Team / Worker 真实执行
  -> Lamboo Skill Runtime / Tools
  -> QA 验收、返工、审批、交付与审计
```

Lamboo 保留完整的 19 个 Agent Identity 岗位池。每次 Mission 只激活完成当前目标所需的岗位，参与人数由 MissionPlan 的能力、依赖、权限、预算和并发约束共同决定。

## 2. 核心原则

- CEO 先生成统一 MissionPlan，Adapter 不按“投诉、PDF、网页”等关键词分流。
- MissionPlan 的任务 ID、依赖、输入引用、验收标准、审批门禁和预算原样映射到 AgentTeams。
- 每个入选岗位保留独立 Agent Identity、权限、并发限制、Trace 和审计归属。
- HiClaw 负责团队协作和任务执行；Lamboo 仍是任务真相、Skill 权限、证据验证和最终交付真相的持有者。
- Worker 只能查询和执行其 Mission、工作包和 Agent Identity 共同允许的 Skill。
- 外部 Agent 声称“完成”不等于 Lamboo 完成。必须有真实、可解析、同 Mission 且同工作包的 ToolRun 证据。

## 3. 官方运行时契约

当前锁定：

```text
HiClaw v1.1.2
commit a99457830fafb99c991bdb666aa8a1eef2f83b12
apiVersion hiclaw.io/v1beta1
```

锁定信息见 `packages/agentteams-adapter/hiclaw-runtime-lock.json`。

HiClaw v1.1.2 的声明式资源包括 Manager、Worker、Team 和 Human，不存在独立 Task CRD。因此 Adapter：

1. 将 Lamboo CEO 映射成本次 Team Leader Runtime Instance。
2. 将 Staffing Engine 选中的其他岗位映射为 Worker Runtime Instance。
3. 通过 Controller `/api/v1/teams` 创建或更新 Team，并等待 Active。
4. 通过 Matrix Leader Room 发送带 DAG、上下文、门禁和验收条件的任务合同。
5. Leader 通过 `[LAMBOO_EVENT]` 回传结构化状态。
6. Lamboo 校验证据，失败则向 Leader 自动发出返工指令。

## 4. Skill Runtime 与权限

Team CRD 为 Worker 注入 `lamboo-skill-runtime` MCP 配置。Worker 的标准流程是：

1. 调用 `lamboo_list_mission_skills`，只获取当前工作包允许的 Skill。
2. 调用 `lamboo_execute_mission_skill`，同时提交 `missionId`、`workPackageId`、`lambooAgentId` 和声明过的 `inputRefs`。
3. 复制返回的真实 `toolRunId`，以 `toolrun://...` 作为完成证据。

服务端依次校验：

- Higress Consumer 身份与本次入选 HiClaw Worker 是否精确一致；
- Lamboo Agent Identity 是否确实被派给该工作包；
- Skill 是否来自 MissionPlan 的能力合同；
- 输入引用是否在工作包声明范围内；
- 高风险动作是否已有审批记录；
- ToolRun 是否完成、属于同一 Mission 和同一工作包；
- ToolRun 是否是具体执行结果，而不是 runtime/config preflight。

`blocked` 和 `rework_required` 属于可恢复状态。Worker 仍可在严格作用域内调用修复所需 Skill，避免“任务被阻塞后又无法修复”的死锁。

### 通用 QA Skill

`artifact_verification` 是内置、只读、可复用的 QA Skill。它根据 QA 工作包声明的上游工作包引用，核验真实 ToolRun，并产生属于 QA 工作包自己的独立 ToolRun。上游 ToolRun 不能冒充 QA 证据。

## 5. 证据、返工与最终验收

状态事件格式：

```text
[LAMBOO_EVENT] {
  "missionId": "...",
  "workPackageId": "...",
  "traceId": "...",
  "status": "running|approval_required|rework_required|completed|blocked",
  "evidenceRefs": ["toolrun://..."]
}
```

完成证据出现以下任一情况时，Lamboo 会把状态降级为 `rework_required`：

- ToolRun 不存在或由 Agent 编造；
- ToolRun 未完成；
- ToolRun 属于其他 Mission 或其他工作包；
- ToolRun 只有 preflight/runtime-ready 结果；
- 证据引用无法验证。

Lamboo 会在 Matrix 中提及 Leader，要求重开原工作包并重新委派原岗位。若 HiClaw 内部子任务已经终态，Leader 会创建 retry 子任务，而不是跳过返工。

所有工作包的证据通过后，AgentTeams 状态先进入 `evidence_ready`。Lamboo 随后把 ToolRun 投影到统一 `skillExecutions` 审计记录，并运行最终交付验收。只有交付物存在、内容有效、能力调用可追溯且 QA 通过时，Mission 和 AgentTeams 才会共同进入 `completed`。

## 6. 本地启动

前提：Docker Desktop 已启动，HiClaw v1.1.2 已安装并运行。

```powershell
.\scripts\configure-hiclaw-lamboo-mcp.ps1
.\scripts\start-lamboo-agentteams-live.ps1
```

`configure-hiclaw-lamboo-mcp.ps1` 会：

- 生成或复用仅存于 `data/runtime/` 的独立后端 Token；
- 配置 Higress MCP Proxy 和直连 Route；
- 启动 Manager 内的动态 Consumer 同步器；
- 自动把后续新建 Worker 加入 MCP Server 和 Route 授权。

需要轮换 Lamboo 与 Higress 之间的后端 Token 时：

```powershell
.\scripts\configure-hiclaw-lamboo-mcp.ps1 -RotateBackendToken
.\scripts\start-lamboo-agentteams-live.ps1
```

动态同步只负责 Higress 入口授权；Lamboo 服务端仍执行精确 Mission/工作包/Agent/Skill 校验。

## 7. 运行与回放

派发或恢复一个 Mission：

```powershell
node scripts\run-agentteams-mission-live.js --mission-id <mission-id>
```

同步运行事件：

```powershell
node scripts\run-agentteams-mission-live.js --mission-id <mission-id> --sync-only --long-poll-ms 30000
```

当 Worker 已完成但 Leader Room 状态未及时对账时：

```powershell
node scripts\run-agentteams-mission-live.js --mission-id <mission-id> --sync-only --nudge-leader
```

对账命令不会伪造状态，只会要求 Leader 检查 Team 结果、重开缺少证据的工作包并回传结构化事件。

## 8. 已验证的真实链路

文档分析 Mission 已完成以下端到端验证：

- 从 19 岗位池动态激活 CEO、研究分析、质量工程 3 个 Agent；
- 创建真实 HiClaw Team 和两个有依赖关系的工作包；
- 研究 Agent 经 Higress 调用 `document_office`，产出 `document_parsed` ToolRun；
- Lamboo 拒绝一次编造 ToolRun 的虚假完成并自动返工；
- Lamboo 拒绝 runtime-ready 预检充当交付证据；
- QA Agent 调用 `artifact_verification`，产出独立 QA ToolRun；
- 两个工作包证据均通过，最终交付验收 accepted；
- Mission、AgentTeams 和 Work Package Execution 均进入 completed。

这条证据链同时覆盖成功路径、失败返工路径和阻塞恢复路径。

## 9. 安全边界

- Token 不写入 MissionPlan、Team 交接文本、交付物或 Git 仓库。
- 后端 Token 位于被 `.gitignore` 排除的 `data/runtime/`。
- Worker 只持有可吊销的 Higress Consumer Token；上游后端 Token 由网关注入。
- MCP 后端默认要求 `x-mse-consumer` 与动态 Staffing 结果精确匹配。
- Matrix E2EE 开启但未配置加密 Adapter 时必须 blocked，不能静默发送明文。
- 不得将未鉴权 Controller 或 Lamboo MCP 后端暴露到公网。
- 诊断脚本只输出状态、ID 和非敏感摘要，不输出 Authorization、Gateway Key 或模型密钥。

## 10. 验证命令

```powershell
npm.cmd run check:agentteams-adapter
node --check server.js
python -m py_compile scripts\hiclaw-mcp-provision.py scripts\hiclaw-worker-mcp-probe.py
```

真实环境只做连通性预检：

```powershell
npm.cmd run smoke:agentteams:live
```

显式创建或更新 smoke Team：

```powershell
node scripts\agentteams-adapter-live-smoke.js --apply
```

`--apply` 会修改目标 HiClaw Runtime，只应在确认目标环境和凭证后执行。
