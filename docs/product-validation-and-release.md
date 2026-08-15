# lamboo 产品验证与发布方案

## 1. 目标

lamboo 的验证体系服务于产品研发和企业交付，重点回答四个问题：

1. CEO 是否根据老板目标生成统一 MissionPlan，而不是命中固定业务分支。
2. Agent 是否按能力、依赖、权限、预算和并发约束动态协作。
3. 外部 Skill、Provider 和连接器是否真实执行，缺少配置时是否诚实阻塞。
4. QA 是否根据真实 ToolRun、文件、URL、服务商结果和 Deliverable Manifest 决定是否完成。

验证通过不代表某个固定流程被写死，而是说明同一套通用合同可以处理不同目标，并在信息不足、权限缺失或执行失败时保持可恢复状态。

## 2. 正常产品链路

```text
老板自然语言指令
  -> CEO Brain
  -> MissionPlan
  -> Plan Verifier
  -> Capability Registry / Skill Runtime
  -> Work Package DAG
  -> AgentTeams / HiClaw
  -> Independent QA
  -> Deliverable Manifest
  -> CEO / Craft 跟进
```

AgentTeams Adapter 只负责把 MissionPlan 中实际入选的岗位投影到团队运行时。任务数量和参与人数由计划动态决定，不能在文档、界面或代码中假设固定团队。

## 3. 验收范围

### MissionPlan

- 直接问答不会创建多余任务。
- 信息不足时先澄清，不擅自补造业务参数。
- 一次性任务与长期自动化正确区分。
- 数据来源、外部副作用、交付物和审批要求结构化声明。

### AgentTeams

- 每个 Worker 保留独立 Agent Identity 和权限边界。
- 工作包依赖、输入引用和验收标准可追踪。
- 编造或跨 Mission 的 ToolRun 会触发返工。
- 阻塞状态可以在配置或授权完成后恢复原任务。

### Skill Runtime

- 每项能力由 `skill-manifest.json` 注册。
- 未注册能力进入通用 capability acquisition 生命周期。
- 外部安装需要来源、版本锁、审批、隔离安装、回滚和安全审查。
- Mock 只用于回归测试，生产路径不能显示成真实连接。

### Provider 与连接器

- Provider 凭证只保存在服务端安全存储中。
- 连接必须绑定当前登录账号和工作区。
- 浏览器不能指定客户归属，也不能读取 API Key 或 OAuth Token。
- 外部写操作必须通过审批和审计。
- 缺少官方授权时返回 `needs_config` 或 `blocked`。

### QA 与交付

- 交付物必须具有真实文件路径、URL 或 Provider 结果。
- 格式、内容、文件哈希和来源引用与 MissionPlan 一致。
- QA 记录不能由上游执行 Agent 自己冒充。
- CEO 和 Craft 只有在 QA 接受后才能对老板表示完成。

## 4. 可复现状态

基础回归覆盖：

- 正常完成：所有依赖和交付物真实存在。
- QA 返工：第一次证据不完整，原工作包修复后重新验收。
- 审批阻断：高风险动作在负责人确认前停止。
- 配置阻断：账号、密钥或平台权限缺失时给出明确处理方式。
- 恢复执行：授权或能力补齐后继续原 MissionPlan，而不是创建无关任务。

这些状态使用合成数据验证协议，不代表已经连接客户生产系统。真实连接状态必须由运行时记录证明。

## 5. 发布门禁

每次涉及 MissionPlan、AgentTeams、Skill、Provider、连接器、QA 或交付协议的变更至少执行：

```bash
npm run build
npm test
npm run check:industry-closure
npm run check:trust-kernel
npm run trust:release-gate
npm run validation:secret-scan
npm run validation:preflight
npm run validation:replay:all
npm run validation:verify
```

每次正式产品发布还必须从同一个已提交源码版本生成桌面端，不允许网页已经更新而官网仍分发旧安装包：

```bash
npm run desktop:release
npm run check:desktop-release-protocol
npm run check:desktop-release
```

发布清单必须记录完整 Git commit、源码树摘要、安装包文件名、大小与 SHA-256。官网只能按该清单分发安装包，不能依赖文件修改时间猜测“最新版”。Web 双实例、桌面安装包和公网下载响应的 commit 必须一致，才可以标记一次发布完成。

真实 Provider 验证按需执行：

```bash
npm run validation:agentteams:live
npm run validation:alibaba:live
npm run validation:connector:live
```

命令输出必须区分 `completed`、`needs_config`、`approval_required` 和 `blocked`。不得为了让门禁变绿而把缺失的真实调用替换为模拟成功。

行业版本的九个可销售闭环还必须通过 [`INDUSTRY-CLOSURE-RUNTIME.md`](./INDUSTRY-CLOSURE-RUNTIME.md) 定义的同一 Mission Kernel 验收。市场目录、Industry Pack 文案或演示数据都不能代替真实数据来源、独立 QA 和 Deliverable Manifest。

## 6. 安全与数据边界

- 使用合成数据或经过明确授权、脱敏的数据。
- Token、Cookie、Authorization Header、连接字符串和客户文件不进入 Git。
- 日志和验证记录只保留必要状态、耗时、摘要和非敏感 ID。
- 高风险 Skill 需要负责人审批与审计。
- 账号、工作区、Mission、工作包和 Agent Identity 必须参与每次授权校验。
- 外部 URL 读取拒绝本地、私网、链路本地和 `.local` 目标。

## 7. 目录

```text
validation/
  README.md
  PRODUCT_OVERVIEW.md
  agentteams/
  evidence/
  reports/
  scripts/
```

生成的 `validation/runs/`、本地凭证和运行缓存由 `.gitignore` 排除。Provider 配置见 [`live-provider-setup.md`](./live-provider-setup.md)，AgentTeams 契约见 [`agentteams-adapter.md`](./agentteams-adapter.md)。
