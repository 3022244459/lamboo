# lamboo

这是一个不依赖 Dify / n8n 的 AI 原生交付工作台。核心不是聊天机器人，也不是固定节点流，而是：

```text
Founder Command -> CEO MissionPlan -> Plan Verifier -> Worker Executor -> Deliverables
```

老板只用一句自然语言提需求。CEO Agent 先理解真实目标、上下文、缺失配置和要交付的结果，再生成统一的 `MissionPlan`。后端只执行这份计划。

## 核心架构

1. **CEO Brain**

   DeepSeek 负责理解老板命令，结合上下文生成结构化 `MissionPlan`。它不按关键词判断“小程序 / PDF / 监控”。

2. **Capability Registry**

   系统把四个员工的能力告诉 CEO：

   - Design Agent：产品流程、页面、老板一屏清单、UI 状态。
   - Code Agent：代码、脚本、PDF、连接器、API、文件处理。
   - QA Agent：验收、回归、误报漏报验证、产物校验。
   - CS Agent / Craft：邮件、客户成功、长期扫描、反馈回流。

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

```powershell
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

```powershell
npm run check:mission-plan
npm run selftest
```

`check:mission-plan` 是离线架构和行为检查。`selftest` 是端到端自检。

真实 CEO 模型 smoke test 需要显式打开，避免日常误消耗额度：

```powershell
$env:RUN_LIVE_MISSION_PLAN_SMOKE="1"
npm run smoke:mission-plan:live
```

这个 smoke test 会让 CEO Brain 处理三个高风险场景：PDF 上下文里新建抽奖应用、复用“刚刚那个邮箱”、抖音长期监控缺数据源。它只验证 MissionPlan，不真正发送邮件或生成客户产物。

DeepSeek 响应较慢时可以单独跑某个案例：

```powershell
$env:RUN_LIVE_MISSION_PLAN_SMOKE="1"
$env:SMOKE_CASE="reuse-previous-recipient"
npm run smoke:mission-plan:live
```

## 关键原则

- 后端不再预判需求类型。
- 前端不再按“小程序 / PDF / 监控”硬渲染。
- 所有新命令先走 CEO MissionPlan。
- 旧 `dispatchStages` / `toolAction` 只保留为历史数据兼容。
- 同一个员工可以收到多个子任务，但 UI 和执行层会合并成一个员工工单。
