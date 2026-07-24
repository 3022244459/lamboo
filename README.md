# lamboo

> 老板一句话，lamboo 调度一个 AI 原生团队完成交付。

lamboo 是面向中小企业老板的 AI 原生交付工作台。它不是聊天机器人，
也不是 Dify/n8n 式固定节点流：老板只给一个自然语言目标，CEO Agent
创建统一 MissionPlan，从 19 个可审计 Agent 身份中按能力动态组队，
AgentTeams/HiClaw 执行协作，QA 独立验收，最终交付可核验的文件、链接或
外部系统回执。

```text
Founder Command -> CEO MissionPlan -> Plan Verifier -> Worker Executor -> Deliverables
```

老板不需要理解 Agent、节点、Prompt 或 API。CEO Agent 会识别真实目标、
已有上下文、缺失配置和交付标准；无法完成的外部动作会明确返回
`needs_config` / `blocked`，不会伪造成功。

## GOAI Agent Infra 2026 比赛入口

本仓库的比赛主场景是 **Lamboo Commerce 企业客户投诉与交付异常自主闭环**：
投诉受理、企业上下文检索、解决方案设计、受控业务动作、独立 QA 与客户
交付组成一个动态 AgentTeams 团队。成功、QA 返工和高风险审批阻塞三种
路径都可确定性重放。

```bash
npm run competition:preflight
npm run competition:replay:all
npm run competition:verify
npm run competition:secret-scan
```

完整环境准备、真实 HiClaw 重跑、证据目录和现场演示步骤见
[`competition/README.md`](competition/README.md)。开源边界见
[`NOTICE`](NOTICE) 与 [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)。

## 核心架构

1. **CEO Brain**

   DeepSeek 负责理解老板命令，结合上下文生成结构化 `MissionPlan`。它不按关键词判断“小程序 / PDF / 监控”。

2. **Capability Registry 与 19 个 Agent 身份**

   系统维护 1 个 CEO Manager 和 18 个专业 Worker 身份。CEO 依据
   MissionPlan 的能力、依赖、访问范围和并发限制动态选择至少三个 Agent，
   而不是把所有请求固定发给同一组角色。完整、机器可读的身份目录位于
   `competition/agentteams/identities/identity-catalog.json`。

3. **Context Memory**

   CEO 每次会看到当前 Mission、历史产物、最近邮箱、数据源、个人中心配置和缺失项，所以可以理解“刚刚那个邮箱”“继续改刚才的小程序”“新做一个抽奖大转盘”。

4. **Plan Verifier**

   Verifier 不替 CEO 做业务决策，只检查计划是否自洽：

   - 要发邮件但没有收件人或 SMTP：阻塞。
   - 要监控抖音但没有数据源：阻塞。
   - 要做应用但没有 Code / QA：要求重规划。
   - 要生成 PDF 但没有 Code / QA：要求重规划。
   - 计划阶段声称“已经发送 / 已经完成”：要求重规划。

5. **Executor**

   执行 CEO 的 `tasks[]`：创建 Watch Mission、派发 Design / Code / QA / Craft、调用 Codex CLI、生成 PDF、发送邮件、保存产物。

## 快速启动

```bash
npm run dev
```

打开：

```text
http://127.0.0.1:4179
```

## 当前能力

- CEO 工作台：自然语言命令转 MissionPlan。
- Worker Queue：按 CEO 计划动态派发四个员工。
- Delivery Artifacts：根据 `deliverables[]` 展示老板可见结果。
- Watch Missions：长期监控任务、定时扫描、输出一屏清单。
- Personal Center：邮箱、部署、水印、签名、数据源配置。
- Run Trace：Agent runs / jobs 状态、日志、错误和重试次数。
- Knowledge / Eval：知识库、人工沉淀和评测集。
- Codex CLI：Code / QA 可在 mission 专属目录真实写文件。

## 验证

```bash
npm run check:mission-plan
npm run selftest
```

`check:mission-plan` 是离线架构和行为检查。`selftest` 是端到端自检。

真实 CEO 模型 smoke test 需要显式打开，避免日常误消耗额度：

```bash
RUN_LIVE_MISSION_PLAN_SMOKE=1 npm run smoke:mission-plan:live
npm run smoke:mission-plan:live
```

这个 smoke test 会让 CEO Brain 处理三个高风险场景：PDF 上下文里新建抽奖应用、复用“刚刚那个邮箱”、抖音长期监控缺数据源。它只验证 MissionPlan，不真正发送邮件或生成客户产物。

DeepSeek 响应较慢时可以单独跑某个案例：

```bash
RUN_LIVE_MISSION_PLAN_SMOKE=1 \
SMOKE_CASE=reuse-previous-recipient \
npm run smoke:mission-plan:live
```

## 关键原则

- 后端不再预判需求类型。
- 前端不再按“小程序 / PDF / 监控”硬渲染。
- 所有新命令先走 CEO MissionPlan。
- 旧 `dispatchStages` / `toolAction` 只保留为历史数据兼容。
- 同一个员工可以收到多个子任务，但 UI 和执行层会合并成一个员工工单。
