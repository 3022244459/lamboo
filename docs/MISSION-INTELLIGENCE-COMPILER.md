# Lamboo Mission Intelligence Compiler

第三阶段把 CEO 的“理解、上下文、人员、模型和工具选择”收敛为一个可审计的编译过程。运行时不再把完整工作区、完整插件市场和所有工具直接塞给每一次模型调用。

## 编译链路

```text
Owner turn
  -> Conversation Boundary
  -> Founder Intent
  -> Four-layer Context Envelope
  -> MissionPlan
  -> Mission Compiler
       -> relevant tool projection
       -> dynamic employee assignment reference
       -> model route and budget
       -> prompt id/version/digest
  -> Plan Verifier
  -> Durable Executor
```

## 会话边界

`lamboo.conversation-boundary.v1` 优先使用产品已经知道的事实：当前选中的 Mission、明确的新会话/继续当前会话模式、等待输入的 checkpoint，以及输入框携带的 `ownerInputContext`。

- “需要”“不用”“已经配置好了”这类短回复，在原 Mission 等待输入时原地续跑。
- 明确新会话时不继承旧 Mission。
- 边界分类是内部状态，不能作为机械化套话展示给老板。

## 四层上下文

`lamboo.context-envelope.v1` 把上下文拆成：

1. `turn`：最新指令、附件、当前时间、会话边界、Founder Intent。
2. `mission`：当前 Mission、当前产物、收件人和必要引用。
3. `workspace`：企业配置、行业包、数据源、近期 Mission 和产物摘要。
4. `runtime`：组织目录、账户限制、执行政策和本次相关工具。

每层独立限额、去重、截断和凭证清理；最终还受总字符预算控制。Envelope 记录 digest 和压缩指标，方便定位上下文污染或无意义膨胀。

## 相关工具投影

Planner 和 Worker 只看到能力契约能匹配的工具：

- 抽象能力匹配 `ready` 工具；
- 显式要求但尚未配置的工具可以为了生成准确配置阻塞而出现；
- 无关工具、高风险工具和整份 Marketplace 目录不会自动暴露；
- Worker 再按单个工作包的 `accessPolicy` 做一次更小的投影。

Marketplace 仍用于发现、安装和配置，不等于模型可调用能力。

## 动态 Worker 与模型路由

MissionPlan 仍由 Staffing Engine 根据能力、权限、并发、负载、模型适配和预算选择员工。Compiler 将最终员工、工具投影、Prompt 版本和模型路由写入每个 task 的 `executionProfile`，本地 Worker 和 AgentTeams 都使用这份执行契约。

模型路由协议 `lamboo.model-router.v1` 提供 `fast`、`balanced`、`deep` 三档：

- 短意图和分类走 `fast`；
- 一般规划和生产工作走 `balanced`；
- QA、证据核验、安全审查、Critic 和高复杂度任务走 `deep`。

路由记录输入/输出预算、目标延迟、成本上限和回退档位。模型网关将 route、Prompt 版本、Token 与估算成本写入统一调用审计。

## Prompt Registry

`lamboo.prompt-registry.v1` 为 CEO Intent、Mission Planner、Plan Critic 和 Worker 提供稳定的 `id + version + digest`。详细业务和安全政策仍可组合进最终提示，但每次调用都能追踪使用了哪个基础 Prompt 版本。

## 验收

运行：

```bash
npm run check:mission-intelligence
```

门禁覆盖：会话续跑、新会话隔离、凭证清理、上下文预算、工具最小暴露、动态 Worker 执行投影、Prompt 版本、模型路由与网关审计。
