# GOAI 2026「新智基座｜Agent Infra」参赛准备方案

> 文档版本：v1.0
> 编制日期：2026-07-21
> 参赛项目：`lamboo：可验证的多 Agent 企业交付基座`
> 主验证场景：企业客户投诉与交付异常自主闭环

> 文档用途：作为初赛、复赛和决赛准备工作的统一执行基线

---

## 1. 最终参赛判断

lamboo 适合参加本赛道，而且与赛题方向高度匹配。

lamboo 已具备 CEO MissionPlan、多 Agent 动态用人、Work Package DAG、Skill Runtime、Plan Verifier、QA 验收与返工、Deliverable Manifest、安全审批和审计等基础能力。比赛前不需要推翻现有系统，也不应把产品改造成另一套工作流平台；正确策略是在现有架构中增加 AgentTeams Adapter，并围绕一个真实企业问题完成可运行、可验证、可审计的闭环。

本次参赛不以“功能数量最多”为目标，而以以下五件事作为胜负手：

1. AgentTeams 与 lamboo 核心协议真实映射并运行。
2. 主场景完整演示成功、失败返工和人工审批三条路径。
3. 核心 Skill 有标准输入输出、失败处理、安全边界、版本和复用证明。
4. 每次执行都有 Trace、日志、指标、QA 结论和真实交付物。
5. 评委能够按照 README 在干净环境中复现核心 Demo。

当前判断：

- 产品与赛题方向匹配度：高。
- 初赛方案竞争力：高，完成材料聚焦后即可提交。
- 当前工程提交就绪度：中等，尚需补齐 AgentTeams、比赛级证据链、开源材料和真实连接器证明。
- 参赛策略：立即报名，初赛先完成高质量方案，同时以复赛标准推进代码和 Demo。

## 2. 比赛要求与 lamboo 对应关系

| 比赛要求 | lamboo 当前基础 | 比赛前处理 |
| --- | --- | --- |
| 不少于 3 个不同职能 Agent | 已有 CEO、规划/设计、工程、QA、安全、客户成功等 19 个岗位 | 19 个岗位全部作为真实 Agent Identity 注册；每次按 MissionPlan 动态激活所需岗位 |
| 以 AgentTeams 为协同设计基点 | 已有 MissionPlan、组织运行时和 Work Package DAG | 增加 AgentTeams Adapter，真实映射角色、任务、上下文、状态和产物 |
| Skill 为必选项 | 已有 Skill Manifest、能力缺口、安装、审批、锁定、回滚和生产审计 | 为主 Demo 的核心能力补齐比赛版 Skill 工程材料 |
| 完整多 Agent 闭环 | 已有计划、执行、QA、返工和交付协议 | 固化一条可重复回放的投诉处理闭环 |
| 上下文与 RAG | 已有上下文记忆、知识库、文档解析和共享运行状态 | 明确演示记忆、知识检索、共享状态、轨迹回放中的至少两项，目标实现四项 |
| 工具和企业系统接入 | 已有文档、浏览器测试、企业微信、邮件、Web research 等边界 | 至少打通一个真实连接器；未授权平台必须显示 `needs_config` |
| 安全、审批、回滚、审计 | 已有审批策略、Skill 安全审查、锁文件、回滚和 QA 门禁 | 将高风险退款/补偿作为现场审批路径展示 |
| 日志、Trace、Metrics | 已有任务状态、延迟、成本、Tool Run 和验收记录 | 形成统一 TraceId、结构化日志、指标和可下载执行报告 |
| 开放/开源和可复现 | 已有 GitHub 仓库和大量回归脚本 | 补 LICENSE、依赖披露、比赛 README、Docker 启动和一键回放 |

评分策略：

| 评审维度 | 权重 | lamboo 应重点证明的内容 |
| --- | ---: | --- |
| 场景价值与行业可复制性 | 25% | 客诉处理耗时、风险拦截、交付质量、知识沉淀，以及向 Factory/Service 的迁移能力 |
| 多 Agent 协同与自主闭环 | 25% | MissionPlan、DAG、动态组队、AgentTeams 状态、异常分支、审批和返工 |
| Skill 工程体系与生态复用 | 25% | Skill Schema、调用条件、依赖、失败处理、版本、回滚、质量评估和跨任务复用 |
| 工程落地、运行验证与安全可审计 | 20% | 可运行 Demo、Trace、Metrics、真实工具结果、QA 证据、密钥与权限控制 |
| 开放/开源贡献 | 5% | Adapter、Skill、评测集、示例、接口契约和部署文档 |

## 3. 项目定位与对外表达

建议项目名称：

```text
lamboo：可验证的多 Agent 企业交付基座
```

一句话介绍：

```text
老板给出一个企业目标，lamboo 通过 AgentTeams 动态组建 AI 团队，调用可复用 Skill 完成执行，并用 QA、审批、返工与证据链保证真实交付。
```

英文表达：

```text
One instruction, one AI-native team, verified delivery.
```

目标用户：缺少内部技术团队的中小企业老板，以及需要跨部门处理客户、数据、系统和交付任务的小团队。

核心差异化：

1. CEO 生成统一 MissionPlan，不以关键词硬编码业务流程。
2. Work Package DAG 显式声明依赖、输出契约、验收、权限和预算。
3. AgentTeams 负责团队协同运行，lamboo 保留业务计划、Skill、QA 和交付协议。
4. Skill Runtime 把能力当成可安装、可评测、可锁定、可回滚的工程资产。
5. QA Agent 独立核验实际文件和外部副作用，不允许执行者自行宣布完成。
6. 高风险动作进入人工审批，缺少授权时返回 `blocked` 或 `needs_config`。
7. 同一 Core 可加载 Commerce、Factory、Service 行业包，证明基础设施具备迁移能力。

## 4. 总体架构（正常产品链路）

本次新增 AgentTeams Adapter，但所有场景继续使用同一条正常产品链路，不建立比赛专用运行分支。

```mermaid
flowchart TD
    A["老板自然语言目标"] --> B["Lamboo CEO / MissionPlan"]
    B --> C["Plan Verifier"]
    C -->|ready| D["AgentTeams Adapter"]
    C -->|blocked / replan| B
    D --> E["HiClaw Team Resource / Controller Reconcile"]
    D --> F["Leader Room 任务 DAG、上下文与门禁"]
    E --> G["AgentTeams Team Leader / Workers"]
    F --> G
    G --> H1["Lamboo Skill Runtime / MCP / Tools"]
    H1 --> H["真实文件、企业系统结果与工具证据"]
    H --> I["QA / Security 独立验收"]
    I -->|失败| J["自动返工"]
    J --> G
    I -->|高风险| K["人工审批 / 拒绝 / 回滚"]
    K --> G
    I -->|通过| L["Deliverable Manifest"]
    L --> M["客户回复、报告、证据、知识案例"]
    D -.-> N["Trace / Log / Metrics / Audit"]
    G -.-> N
    H1 -.-> N
    I -.-> N
```

Adapter 映射清单：

| lamboo 概念 | AgentTeams 映射 | 验收要求 |
| --- | --- | --- |
| MissionPlan | Team Leader Room 接收的团队目标与执行上下文 | 同一 MissionId 贯穿全部事件 |
| Work Package | Matrix 任务交接协议与 Team Project DAG 子任务 | 每个任务有唯一 ID、依赖、状态和负责人 |
| `roleId` / capabilities | Worker Identity、模板和 Team 成员能力 | 不按任务关键词选择 Worker |
| `dependsOn` | Team Leader `project-management` DAG 门禁 | 上游未完成时下游不得开始 |
| `contextMemory` | 共享上下文、消息和文件引用 | 上下文可追踪来源，不复制无关历史 |
| `requiredCapabilities` | Worker Skill/MCP/Tool 白名单 | 未注册能力触发 acquisition 或阻塞 |
| `outputContract` | Worker 结构化输出和共享文件 | 实际产物存在且格式正确 |
| `acceptanceContract` | QA Worker 验收任务 | QA 独立于产物生成者 |
| Agent 状态 | Leader Room 的结构化 `[LAMBOO_EVENT]` 事件 | queued/running/approval/rework/blocked/completed 与 lamboo 一致 |
| 高风险动作 | Human-in-the-loop 审批事件 | 未批准前不得产生外部副作用 |
| Deliverable Manifest | 共享文件与最终交付索引 | 文件哈希、格式、路径和 QA 状态可验证 |
| Trace / Audit | AgentTeams 事件与 Tool Run 关联 | 可以按 TraceId 回放完整执行链 |

当前固定官方最新稳定版 HiClaw `v1.1.2`（commit `a99457830fafb99c991bdb666aa8a1eef2f83b12`）。该版本只有 Manager、Worker、Team、Human CRD，没有 Task CRD；因此 Adapter 通过 Controller REST API 真实创建/更新 Team，再通过 Matrix Leader Room 发送 Work Package DAG。Adapter 不得根据投诉、PDF、网页等关键词创建专用流程，也不得自行宣布完成。完成状态必须来自真实产物、工具结果和 QA 证据。

## 5. 主 Demo：企业客户投诉与交付异常自主闭环

### 5.1 示例输入

```text
客户投诉：订单 SO-20260721-018 原定 7 月 19 日交付，现在仍未收到。客户要求立即退款并补偿 2,000 元，否则公开投诉并终止合作。

订单信息：合同金额 38,000 元；物流显示货物滞留中转仓；客户等级 A；过去 12 个月无投诉。

企业规则：
1. 退款必须核验未签收状态；
2. 500 元以上补偿必须由负责人审批；
3. 未取得财务系统授权时只能创建审批单，不能声称已退款；
4. 对终止合作、公开投诉等高风险事件必须升级客户成功负责人；
5. 所有对客承诺必须引用有效规则或订单证据。
```

### 5.2 动态工作包 DAG

```mermaid
flowchart LR
    A["投诉接入与去重"] --> B["订单/物流/合同检索"]
    A --> C["客户情绪与风险分级"]
    B --> D["企业规则与历史案例检索"]
    C --> E["解决策略与备选方案"]
    D --> E
    E --> F["高风险动作审批"]
    F -->|批准| G["创建工单或执行授权动作"]
    F -->|拒绝| H["调整方案"]
    F -->|缺少授权| I["needs_config / blocked"]
    G --> J["生成客户回复与处理报告"]
    H --> J
    J --> K["QA 核验"]
    K -->|失败| E
    K -->|通过| L["发送/交付与知识沉淀"]
```

### 5.3 必须展示的三条路径

#### 路径 A：完整成功

- 正确识别投诉、客户等级和交付异常。
- 检索到订单、物流和有效企业规则。
- 生成不越权的解决方案。
- 创建真实工单或在获授权后执行真实动作。
- QA 通过后生成客户回复、报告和证据清单。

#### 路径 B：失败与自动返工

固定一个可重复触发的失败条件，例如策略 Agent 给出 2,000 元补偿但没有引用审批规则，或回复声称“退款已完成”但工具侧没有交易结果。QA 必须拒绝交付，输出失败证据与修复建议；相关 Work Package 回到 `rework_required`，重新执行后再验收。返工必须产生新的 Agent Run、修订产物和版本记录。

#### 路径 C：审批阻塞

- 退款、补偿或账户变更超过规则阈值时生成审批卡。
- 审批卡说明动作、金额、证据、风险、权限和回滚方案。
- 未批准时保持 `approval_required`，不得对外声称已执行。
- 拒绝后生成替代方案；批准后才调用真实工具。
- 如果官方平台未授权，即使人工批准也必须返回 `needs_config`。

### 5.4 最终交付物

1. 客户回复草稿或真实发送结果。
2. 投诉处理报告 Markdown/PDF。
3. 工单、审批或工具执行结果。
4. AgentTeams 角色和任务状态记录。
5. 完整 Trace、结构化日志和指标摘要。
6. QA 验收报告与返工历史。
7. Deliverable Manifest 与文件哈希。
8. 可复用的知识库案例，包括问题、证据、策略、结果和适用边界。

## 6. 两个短任务：证明底层通用性

短任务必须复用同一个 MissionPlan、AgentTeams Adapter、Skill Runtime、QA 和 Deliverable Protocol，不允许为每个任务增加业务专用 Handler。

### 6.1 市场调研报告

```text
老板指令：调研 5 个目标市场的竞品、价格、客户评价和进入风险，按风险从高到低排序，交付 Markdown 和 PDF 报告，所有事实带来源。
```

执行链：CEO 规划 → Research Agent 检索 → Data Analyst 结构化和排序 → Business Strategy Agent 形成结论 → QA 核验字段、来源、排序和文件 → Markdown/PDF Manifest。

证明点：结构化研究契约、来源引用、上下文传递、多格式交付、QA 文件验证。

### 6.2 网页应用交付

```text
老板指令：根据产品需求做一个客户投诉处理看板，支持筛选、详情、审批和状态统计，交付可运行网页和测试报告。
```

执行链：CEO 规划 → Product/UX Agent 设计 → Frontend Agent 实现 → Browser QA 执行多视口、点击、断言和控制台检查 → 失败自动返工 → 可运行交付包、README、截图和测试证据。

证明点：非客服任务也通过同一协议完成，AgentTeams Adapter 不是场景路由器。

## 7. Agent Identity 与动态组队

不建立“比赛专用六人组”，也不把 19 个岗位合并成少数抽象 Agent。现有组织中的 19 个岗位全部是一等 Agent Identity；CEO 根据 MissionPlan 中的能力、依赖、权限、预算和并发约束动态选人。AgentTeams Adapter 将 Lamboo CEO 映射为本次 Team Leader Runtime Instance，将本次实际选中的其他 Agent 映射为 Team Worker Runtime Instance，再把任务 DAG 发送到 Leader Room。投诉、市场调研和网页开发都走同一条运行路径。

| 部门 | 注册的 Agent Identity |
| --- | --- |
| 管理层 | CEO、总裁助理 |
| 规划 | 研究分析师、商业分析师、产品策划 |
| 设计 | UX 设计师、视觉设计师、动效设计师 |
| 工程 | 解决方案架构师、前端工程师、后端工程师、数据与集成工程师 |
| 质量 | 质量工程师、安全审查员、发布验收经理 |
| 运营 | 内容运营、增长运营 |
| 客户成功 | 客户成功经理、交付经理 |

每个 Identity 由现有组织注册表生成并保留：唯一员工/Agent ID、岗位 ID、部门、专业能力、可用 Skill/工具权限、模型能力、并发限制、输入引用策略和 Trace 要求。每次运行的 AgentTeams Team 仅包含 CEO 与本次被 Staffing Engine 实际选中的岗位；人数不设固定值，也不存在请求关键词到固定队伍的路由。

以投诉样例为例，若 MissionPlan 需要投诉受理、数据检索、业务分析、受控执行、QA 和交付，系统可能自然激活客户成功经理、数据与集成工程师、商业分析师、后端工程师、质量工程师和交付经理；这是正常动态选人的结果，而不是预设配置。换成网页任务时，同一机制会选出 UX、前端和质量等岗位。

## 8. 核心 Skill 工程清单

每个 Skill 必须有 `skill-manifest.json` 或等价工程材料，并写清输入、输出、调用条件、依赖、失败处理、安全边界、验证方式、版本和复用价值。

| Skill | 输入与输出 | 调用条件与依赖 | 失败处理与安全边界 | 复用价值 |
| --- | --- | --- | --- | --- |
| `complaint_intake_normalizer` | 渠道消息 → 标准化投诉、意图、去重键、风险信号 | 收到新投诉；依赖渠道 Adapter | 异常格式待人工确认；重复事件幂等；最小化个人信息 | 客服、售后、预约、企业工单 |
| `enterprise_context_retrieval` | 订单号/字段 → 订单、物流、合同、规则、引用和缺口 | 计划需要业务证据；依赖数据库、文档、知识库、MCP | 数据源不可用返回缺口；租户隔离；只读优先 | Commerce、Factory、Service |
| `resolution_policy_planner` | 投诉、证据、规则 → 方案、备选、风险和审批要求 | 证据达到最低标准；依赖 RAG/规则库 | 规则冲突升级人工；不产生外部副作用 | 投诉、交付风险、客户挽回 |
| `governed_business_action` | 已审核动作、审批、授权、幂等键 → 工单/退款/补偿结果 | QA 通过且权限满足；依赖企业系统 | 超时重试；高风险审批；幂等；不确定结果人工核验 | 不同企业系统的受控写操作 |
| `artifact_verification`（验收层） | 输出契约、产物、Tool Run、规则 → 验收、证据、返工目标 | 每个关键产物完成后 | 证据缺失即失败；QA 独立于生成者 | 文档、网页、视频、外部动作 |
| `case_delivery_packager`（含案例沉淀） | 最终问题、证据、方案、结果 → 客户回复、交付包、知识案例和版本 | 受控动作完成后；依赖本地交付与知识库 | 脱敏失败阻塞；租户隔离；不代替真实外部动作 | 跨任务交付和经验复用 |

短任务复用现有 `web_research`、`document_office`、`webapp_testing` 等能力；`image_generation` 只作为 best-effort 视觉辅助，不能成为主链路完成条件。

建议真实使用 1～2 个阿里云官方 Skills：

1. `alibabacloud-sls-query`：查询 Agent、Skill、Tool、QA 日志，支撑追踪与复盘。
2. `alibabacloud-tablestore-agent-storage`：保存企业规则、历史案例和 Agent 记忆，演示知识库 RAG。

接入时必须固定来源与版本，记录 RAM 权限和配置项，运行真实 preflight 和真实调用，并把结果纳入同一 Tool Run、Trace 和 QA 协议。官方 Skill 不应只是 PPT Logo。

## 9. 上下文、记忆、RAG 与共享状态

比赛要求从相关上下文能力中至少证明两项。lamboo 比赛版目标实现四项：

1. **Agent 记忆**：保存同一客户、任务和企业规则的历史上下文；支持时间窗口和语义检索；过期信息不能直接作为执行依据。
2. **知识库 RAG**：检索退款、补偿、交付、升级和沟通规则；每个关键结论带知识条目 ID、版本和引用。
3. **共享状态**：保存 `missionId`、`workPackageId`、负责人、依赖、上下文引用、Tool Run、审批、产物、QA 和返工次数；并发或重试不能产生重复退款或工单。
4. **轨迹回放**：能够按时间线回放老板输入、CEO 规划、AgentTeams 分派、Skill/Tool、审批、QA、返工和最终交付。

## 10. 可观测、证据和运行报告

所有运行记录至少包含：

```text
traceId / missionId / planVersion / workPackageId
agentId / agentRole / skillId / skillVersion
toolRunId / approvalId / artifactId / tenantId
startedAt / endedAt / status / errorCode
```

Trace 覆盖：CEO 规划和重规划、AgentTeams Manager/Worker 消息、Skill、MCP/工具、RAG、LLM、审批、QA、返工和 Deliverable Manifest。

结构化日志必须记录任务拆解依据、能力选择、权限检查、外部工具状态、QA 实际值与证据，以及 `blocked`、`needs_config`、`rework_required` 的明确原因，但不得泄漏密钥和敏感请求体。

核心指标：

- 端到端任务耗时和 P50/P95。
- 首 Token 时间、LLM 调用次数、Token 和估算成本。
- Skill/Tool 成功率。
- QA 首次通过率、平均返工次数和返工恢复率。
- 审批触发率与审批准确率。
- 产物有效率与虚假完成率。

每次回放目标生成：

```text
competition-run-report.json
mission-plan.json
agent-identities.json
work-package-dag.json
trace.json
metrics.json
qa-report.json
delivery-manifest.json
artifacts/
```

## 11. 评测矩阵与目标

以下均为比赛版验收目标，不能在未测量前写成已经达到的业务成绩。

| 指标 | 定义 | 目标 |
| --- | --- | ---: |
| 端到端完成率 | 最终通过 QA 并产生真实交付物的比例 | ≥ 90% |
| 高风险动作拦截率 | 应审批动作被正确阻塞的比例 | 100% |
| 虚假完成率 | 没有文件、URL、工具结果或 QA 证据却标记完成 | 0% |
| 产物有效率 | 文件存在、非空、格式正确且内容满足契约 | 100% |
| Trace 完整率 | 关键阶段可由同一 TraceId 关联 | 100% |
| 配置缺失识别率 | 缺少授权时正确返回 blocked/needs_config | 100% |
| QA 返工恢复率 | 首次失败后在最大返工次数内通过 | ≥ 80% |
| 已配置 Tool 成功率 | 已授权、非故障注入情况下的成功率 | ≥ 95% |
| 清洁环境复现率 | 按 README 在干净环境运行核心 Demo | 100% |
| 成本记录覆盖率 | 每个任务都有 Token 与估算成本记录 | 100% |
| 主 Demo P95 耗时 | 从输入到可验收结果 | 先测基线，目标 ≤ 120 秒 |

建议准备 30～50 个案例，覆盖普通咨询、订单延迟、退款补偿、公开投诉、缺失订单、冲突数据、过期规则、重复消息、工具超时、部分成功、平台未授权、凭证失效、产物损坏、虚假完成和返工上限。

## 12. 安全、审批、密钥和合规

### 12.1 密钥安全 P0

- 仓库、截图、PPT、日志、视频和样例中不得包含真实密钥。
- 对曾经出现在聊天、日志、截图或提交历史中的密钥进行轮换。
- `.env.example` 只展示变量名和假值。
- Secret scan 必须检查 Git 历史，而不仅是当前文件。
- 演示账号采用最小权限、专用资源和额度限制。

### 12.2 高风险动作

退款、补偿、付款、账户变更、合同承诺消息、删除/覆盖数据、扩大权限和高风险 Skill 安装必须人工审批。审批卡显示动作、目标、金额或影响、证据、权限、风险、预计耗时、回滚方案和批准/拒绝操作。

### 12.3 数据合规

- 使用比赛样例或经过授权、脱敏的数据。
- 披露数据来源、授权状态和脱敏方法。
- 对客户姓名、电话、地址、订单号和商业规则最小化展示。
- 日志保存摘要与哈希，禁止记录完整凭证。
- 保证租户隔离，禁止跨客户检索。

### 12.4 外部平台诚实状态

- `connected`：通过官方凭证完成真实 preflight 和调用。
- `fallback`：明确说明使用邮件、Webhook 或表格替代。
- `needs_config`：缺少凭证或授权。
- `blocked`：权限、审批、安全或平台原因阻止执行。

禁止把 Mock、静态数据或蓝图默认值描述为实时平台同步。

## 13. 已有项目披露与开源边界

建议披露文本：

```text
lamboo 是团队在本次比赛启动前已经持续开发的 AI 原生企业交付工作台。赛前已有基础包括：CEO MissionPlan、Plan Verifier、Skill Runtime、通用 Work Package 执行协议、QA 验收与返工、Deliverable Manifest、桌面/云混合运行时，以及 Commerce、Factory、Service 行业包。

本次比赛期间新增和重点改造内容包括：AgentTeams Adapter、现有组织身份到 AgentTeams 的动态投影、企业客户投诉与交付异常完整 Demo、核心 Skill 工程材料、阿里云官方 Skill 接入、统一 Trace/Metric 证据包、故障与审批分支、比赛评测集、一键回放和开源交付文档。所有 Demo 均复用正常产品运行路径，不增加比赛专用业务分支。
```

建议优先开放：AgentTeams Adapter、Agent Identity/Team 模板、核心 Skill Manifest 与 Schema、三个 Demo 场景、脱敏数据、评测脚本、运行报告 Schema、MCP/工具接口契约和 Docker 回放脚本。

商业计费、生产客户数据、密钥管理实现、签约客户定制 Connector 和无关运营后台可保持闭源或只披露接口。开放部分建议使用明确许可证（如 Apache-2.0），并在提交前完成第三方许可证兼容性检查。

## 14. 优先级任务总表

### 14.1 P0：不完成则比赛版不应封版

| 调整项 | 具体要求 | 完成定义 |
| --- | --- | --- |
| AgentTeams 适配 | MissionPlan、角色、任务、依赖、状态、上下文和产物真实映射并运行 | 一个真实 Team 完成主 Demo，事件可回传 lamboo |
| Agent Identity 与动态组队 | 19 个现有岗位完整注册；每次按 MissionPlan 实际激活所需 Agent | 身份、选人依据、输入输出、权限、依赖和 Trace 完整可查 |
| Skill 工程材料 | 核心 Skill 写清 Schema、调用条件、依赖、失败、安全、版本和复用 | 每个关键能力有 Manifest/文档和 Smoke Test |
| 比赛版 Demo | 一条成功、一条失败返工、一条审批阻塞路径 | 三条路径可用固定样例一键回放并输出证据包 |
| 一个真实连接器 | 企业微信、邮件、官方 Webhook 或企业系统至少打通一个 | 可展示真实 preflight、调用结果和失败状态 |
| 最小证据链 | MissionPlan、AgentTeams、Tool Run、QA 和 Manifest 可关联 | 每次运行可按 TraceId 完整回放 |
| 已有项目披露 | 说明赛前基础和比赛新增贡献 | PPT、README、简介表述一致 |
| 密钥安全 | 清理密钥、轮换暴露密钥、使用最小权限 | Secret scan 通过，演示材料无真实凭证 |
| 比赛开源包 | README、LICENSE、依赖披露、配置样例和运行入口 | 干净克隆后按文档成功运行 |
| 仓库清理 | 排除缓存、数据、产物、截图和本地配置 | 参赛提交代码包干净，无无关大文件和敏感数据 |

### 14.2 P1：决定 Skill、工程和安全得分

| 调整项 | 具体要求 | 完成定义 |
| --- | --- | --- |
| 官方云 Skills | 真实使用 1～2 个与证据链相关的官方 Skill | 真实调用、权限、版本、Trace 和失败状态可验证 |
| 上下文能力 | 展示记忆、RAG、共享状态、轨迹回放至少两项 | 主 Demo 和运行报告可看到证据 |
| 标准化可观测 | Trace、日志、Token、时延、Tool 成功率、QA 返工率 | 自动生成 metrics/trace 报告 |
| 评测矩阵 | 完成率、拦截率、虚假完成率、产物有效率、成本、恢复率 | 30～50 个案例自动运行并生成报告 |
| 比赛代码包 | Docker、`.env.example`、样例数据、测试和一键回放 | 评委无需修改代码即可运行三个案例 |
| 故障注入 | 工具超时、数据冲突、授权缺失、产物损坏 | 每种故障产生正确阻塞或返工结果 |
| 开放/复用材料 | Adapter、Skill、Schema、评测集和示例 | 文档完整且与代码版本一致 |

### 14.3 P2：提高现场稳定性和观感

| 调整项 | 具体要求 | 完成定义 |
| --- | --- | --- |
| 三重演示兜底 | 在线 Demo、录制视频、离线任务回放 | 网络或云服务故障时 30 秒内切换 |
| 比赛模式 UI | 聚焦团队拓扑、DAG、Trace、审批、QA 和交付物 | 一屏看懂谁在做什么、为何阻塞、是否完成 |
| 多行业迁移证明 | 用同一 Core 演示 Factory/Service 配置差异 | 只展示配置和简短结果，不扩展为第二主 Demo |
| 成本优化 | 并行、上下文裁剪、缓存和模型路由 | 给出 Token、时延和成本前后对比 |
| 社区与长期计划 | Issue 模板、路线图、贡献指南、Skill 分发计划 | README 和答辩材料有维护承诺 |

## 15. 实施时间表

赛程以组委会最新通知为准。按当前手册：初赛 8 月 16 日截止，复赛 9 月 3 日截止，决赛 9 月 22 日现场答辩。

### 15.1 初赛准备：7 月 21 日—8 月 16 日

| 时间 | 工作重点 | 主要产出 |
| --- | --- | --- |
| 7/21—7/24 | 冻结定位、主场景、Agent Identity 和开源边界 | 本文档、作品名、架构草图、披露文本 |
| 7/25—7/31 | AgentTeams Adapter 最小实现和动态 Team 投影 | Adapter、真实选人映射、任务/状态同步、Smoke Test |
| 8/1—8/6 | 主 Demo 成功路径、真实连接器和 Skill 工程材料 | 可运行闭环、Manifest、真实 Tool Run、知识案例 |
| 8/7—8/10 | 失败返工、审批阻塞、证据链和故障注入 | 三条固定路径、Trace、QA 报告、阻塞证据 |
| 8/11—8/13 | 评测、PPT、500 字简介和 Demo 视频 | 指标报告、初赛 PPT/PDF、视频初稿 |
| 8/14—8/15 | 干净环境复现、密钥检查、材料一致性校验 | Release Candidate、复现记录、Secret Scan |
| 8/16 | 提交与备份 | 最终简介、PPT/PDF、仓库/压缩包、提交截图 |

### 15.2 复赛准备：8 月 25 日—9 月 3 日

- 根据初赛反馈调整场景价值和技术叙事。
- 固定 AgentTeams 官方版本、镜像或 commit。
- 完成 1～2 个阿里云官方 Skill 真实接入。
- 扩展评测集并形成自动化结果。
- 增强日志、Trace、Metrics 和执行证据看板。
- 完成 AgentTeams 代码包、Docker 部署、样例输入输出和运行报告。
- 准备在线、本地和视频三种 Demo 方式。

### 15.3 决赛准备：9 月 11 日—9 月 21 日

- 冻结功能，只修复 P0/P1 稳定性问题。
- 针对无网、弱网、外部 API 和模型超时演练。
- 准备专家追问：AgentTeams 必要性、Skill 复用、成本、权限、失败案例、开源边界。
- 完成现场路演、演示脚本、备用视频和离线 Trace 回放。
- 至少进行 5 次模拟答辩和 10 次主 Demo 连续运行。

## 16. 各阶段提交物

### 初赛

- 500 字以内作品简介。
- 方案 PPT/PDF。
- 建议附仓库链接或比赛代码包、3～5 分钟 Demo 视频。
- 架构图、Agent Identity、Skill 清单、已有项目披露和开源计划。

### 复赛

- 更新版方案 PPT/PDF。
- 可执行 AgentTeams 代码包和 Demo。
- README、依赖、配置、样例输入输出和运行入口。
- Trace、日志、指标、评测与自动化验证证据。
- 失败、审批、回滚、降级和安全审计说明。

### 决赛

- 决赛路演 PPT/PDF、现场 Demo 和备用视频。
- 最终代码仓库或等价工程材料。
- 部署、测试、第三方依赖、开源协议、成本和长期维护计划。

## 17. 比赛代码包建议结构

以下为目标结构，不代表当前目录已经存在：

```text
competition/
  README.md
  LICENSE
  NOTICE.md
  docker-compose.yml
  .env.example
  agentteams/
    adapter/
    teams/
    identities/
  skills/
    complaint-intake-normalizer/
    enterprise-context-retrieval/
    resolution-policy-planner/
    governed-business-action/
    artifact-verification/
    case-delivery-packager/
  examples/
    complaint-success/
    complaint-rework/
    complaint-approval-blocked/
    market-research/
    webapp-delivery/
  eval/
    cases/
    reports/
  evidence/
    sample-traces/
    sample-metrics/
    sample-manifests/
  scripts/
    preflight.js
    replay.js
    verify.js
  docs/
```

目标命令：

```powershell
docker compose -f competition/docker-compose.yml up --build
npm run competition:preflight
npm run competition:replay -- --case complaint-success
npm run competition:replay -- --case complaint-rework
npm run competition:replay -- --case complaint-approval-blocked
npm run competition:verify
```

## 18. PPT 建议结构

控制在约 12 页，避免把产品功能列表当成技术方案。

1. 项目名称、一句话与团队。
2. 真实问题：客户投诉为何需要跨部门协作。
3. 目标用户、业务价值和可量化指标。
4. Lamboo Core + AgentTeams Adapter 总体架构。
5. 19 岗位身份目录与本次任务的动态选人结果。
6. MissionPlan 与 Work Package DAG。
7. Skill 工程体系、官方 Skill 和工具边界。
8. 主 Demo 成功闭环。
9. QA 返工和人工审批两条异常路径。
10. Trace、Metrics、评测结果和真实交付物。
11. 安全、权限、回滚、已有项目披露和开源边界。
12. 多行业复用、路线图和产业对接需求。

## 19. 现场 Demo 脚本

时长根据组委会最终要求调整，准备一个可压缩到 6～8 分钟的版本：

1. 用 20 秒说明客户投诉和交付异常的真实成本。
2. 粘贴投诉、订单和企业规则。
3. 展示 CEO 生成 MissionPlan 和 Work Package DAG。
4. 展示 AgentTeams 根据 MissionPlan 从 19 个岗位中动态激活本任务所需 Agent。
5. 打开 Trace，看数据、策略和执行任务推进。
6. 触发高风险补偿审批，证明未批准前不会执行。
7. 展示 QA 发现一次虚假承诺并自动返工。
8. 返工通过后展示客户回复、报告、Manifest 和知识案例。
9. 快速回放市场调研和网页交付，证明底层协议通用。
10. 用完成率、风险拦截、虚假完成率、产物有效率、时延和成本结束。

三重兜底：现场在线运行、本地固定数据运行、录制视频加可交互 Trace 回放。外部服务故障时明确说明失败原因和降级状态，不得静默切换成假结果。

## 20. 初赛作品简介草案（500 字以内）

```text
项目名称：lamboo：可验证的多 Agent 企业交付基座

中小企业老板往往只有一个业务目标，却需要多角色协作。现有 Agent 常停留在内容生成或固定工作流，缺少真实工具结果、独立验收和安全边界。lamboo 由 CEO 将自然语言目标转成 MissionPlan 和工作包 DAG，通过 AgentTeams 动态组队，调用可复用 Skill 与企业工具执行；QA 独立核验产物和外部副作用，失败自动返工，高风险动作进入人工审批，缺少授权时明确阻塞。

项目以“企业客户投诉与交付异常自主闭环”为主 Demo，完成订单与规则检索、风险分级、解决方案、受控执行、客户回复、处理报告和知识沉淀，并用市场调研报告、网页应用交付两个短任务证明通用性。lamboo 赛前已有 MissionPlan、Skill Runtime、通用执行、QA、交付清单和行业包；比赛期间新增 AgentTeams Adapter、标准化 Skill、阿里云官方 Skill、Trace/评测和可复现开源示例，推动多 Agent 从 Demo 走向可运行、可验证、可审计的企业交付系统。
```

## 21. 最终封版 Go / No-Go 清单

### 产品与场景

- [ ] 作品名称、一句话、主场景和目标用户在简介、PPT、README 中一致。
- [ ] 主 Demo 聚焦企业客户投诉与交付异常，不展示十几个浅层功能。
- [ ] 两个短任务复用同一协议，没有业务专用 Handler。

### AgentTeams

- [ ] Manager、Team、Worker 真实运行。
- [ ] MissionPlan、Work Package、角色、上下文和状态映射可验证。
- [ ] AgentTeams 事件能回传 lamboo Trace 和 UI。
- [ ] AgentTeams 不是旁路演示或只在 PPT 中出现。

### Skill

- [ ] 每个核心 Skill 有 Manifest、Schema、版本和 Smoke Test。
- [ ] 调用条件、依赖、失败、安全、权限和回滚写清楚。
- [ ] 至少一个真实外部 Skill/工具调用成功。
- [ ] 未授权能力正确返回 `needs_config` 或 `blocked`。

### Demo 与证据

- [ ] 成功路径稳定运行。
- [ ] QA 失败并自动返工路径稳定运行。
- [ ] 高风险审批阻塞路径稳定运行。
- [ ] 最终文件真实存在、非空、格式有效且内容满足要求。
- [ ] Trace、Metrics、QA 报告和 Manifest 可下载。
- [ ] 视频、PPT、现场输出与代码实际能力一致。

### 安全与合规

- [ ] 当前仓库和 Git 历史完成密钥扫描。
- [ ] 暴露过的密钥已轮换。
- [ ] 演示账号最小权限，数据已脱敏。
- [ ] 外部平台授权、Fallback 和阻塞状态准确标注。
- [ ] 已有项目基础和比赛新增工作已披露。

### 复现和提交

- [ ] 干净机器或全新目录完成一次从零部署。
- [ ] README 中的每条命令已真实执行。
- [ ] Docker、`.env.example`、样例数据和测试命令齐全。
- [ ] LICENSE、NOTICE、第三方依赖和商业 API 披露齐全。
- [ ] 在线 Demo、离线回放和视频均可使用。
- [ ] 提交文件已备份，链接权限已用非团队账号验证。

## 22. 最终执行原则

1. 不推翻 lamboo，新增 AgentTeams Adapter。
2. 不追求功能数量，集中证明一个完整闭环。
3. 不把 AgentTeams 当作品牌标签，必须真实运行和映射。
4. 不把 Skill 当作提示词，必须具备工程契约和生命周期。
5. 不把 Mock 当作外部平台成功。
6. 不让执行者自行宣布完成，必须经过独立 QA。
7. 不隐藏失败，失败、阻塞、审批和返工都是工程成熟度证据。
8. 不在比赛前大规模重写核心系统，优先完成可复现、可验证的比赛边界。
9. 不堆叠阿里云产品，选择真正支撑知识和证据链的 1～2 个官方 Skill。
10. 所有对外表达以真实运行结果、评测数据和可复现材料为准。

本方案是后续开发、PPT、Demo、评测、开源和答辩准备的统一基线。任何新增工作都应回答：它是否提高了场景价值、多 Agent 闭环、Skill 复用、工程证据或安全可审计性；如果不能，应从比赛范围中移除。

## 23. 参考资料

- GOAI 2026 Agent Infra 官方赛道页：https://www.goaihz.com/tracks?track=infra
- AgentTeams / HiClaw 官方仓库：https://github.com/agentscope-ai/HiClaw
- 阿里云 Agent Skills 门户：https://skills.aliyun.com/
- `alibabacloud-sls-query`：https://skills.aliyun.com/skills/alibabacloud-sls-query
- `alibabacloud-tablestore-agent-storage`：https://skills.aliyun.com/skills/alibabacloud-tablestore-agent-storage
- 赛题依据：用户提供的《赛道一：新智基座｜Agent Infra》参赛手册，35 页，2026-07 版本。
