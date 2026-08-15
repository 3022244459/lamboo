# lamboo

> One instruction, one AI-native team, real delivery.<br>
> 老板一句话，lamboo 调度一个 AI 原生团队完成交付。

lamboo 是面向中小企业老板和小型团队的 AI 原生交付工作台。它希望提供一种
接近 Codex 的工作方式：用户只描述目标，不需要先学习 Agent、节点、Prompt、
API 或工作流编排；系统负责理解任务、制定计划、组织协作、调用工具、检查结果，
并交付真正可使用的文件、应用、报告、链接或外部系统回执。

lamboo 不是一个只会对话的聊天机器人，也不依赖固定节点流来覆盖业务需求。
所有自然语言目标统一进入同一套通用执行协议，由 CEO 根据当下上下文动态规划，
而不是匹配某个业务专用 Handler。

```text
Owner Request
  -> CEO Brain
  -> MissionPlan
  -> Capability & Safety Check
  -> Dynamic Staffing
  -> AgentTeams Execution
  -> Independent QA
  -> Deliverable Manifest
  -> Owner-visible Delivery
```

## 用户只需要说出目标

例如：

```text
读取这份合同，提取所有价格、付款和违约条款。
帮我调研最近一个月的行业变化，给出带来源的管理层报告。
做一个员工签到小程序，异常补签需要审批。
每天早上检查经营异常，只告诉我最重要的五件事。
把刚才生成的文件发给之前那个收件人。
做一个可以直接打开使用的客户服务工作台。
生成一份演示文稿、一段宣传视频或一个数据看板。
```

这些示例不是产品内置的固定流程。CEO Brain 会根据当前请求、对话上下文、已有
产物、可用 Skill、数据权限和交付要求，实时生成 CEO MissionPlan 与工作包依赖图。
换一个完全不同的目标，仍然复用同一套规划、执行、验收和交付机制。

## 通用执行模型

### CEO Brain

CEO Brain 负责理解用户真正想得到的结果，并决定：

- 这是直接回答、一次性交付，还是长期运行任务；
- 需要哪些输入、专业角色、Skill 和企业连接器；
- 哪些工作可以并行，哪些存在前置依赖；
- 最终应交付什么，以及如何证明它真的完成；
- 缺少配置、授权或能力时，是暂停、请求批准，还是获取新能力。

后端执行 CEO 生成的 `MissionPlan`，不会用“看到 PDF 就走 PDF 分支”“看到监控
就走监控分支”之类的关键词路由替代规划。

### Dynamic Staffing

lamboo 维护一组具有明确职责、能力、工具权限和并发限制的 Agent Identity。
Staffing Engine 根据每个 Mission 的实际工作包动态选择参与者，不预设固定团队，
也不会把所有任务永远交给同一组 Agent。

设计、研究、工程、数据、质量、安全、交付和客户成功等角色可以按需加入；
简单任务使用更小的团队，跨领域任务则形成带依赖关系的协作 DAG。

### Capability Registry 与 Skill Runtime

能力不由页面上的功能菜单定义，而由统一 Capability Registry 与可审计的
`skill-manifest.json` 定义。每个 Skill 声明输入、输出、风险、权限、配置需求、
真实适配器和验证方式。

当 Mission 需要一个尚未具备的能力时，系统进入通用能力获取流程：

```text
Capability Gap
  -> Source Discovery
  -> Approval & Security Review
  -> Isolated Install / Adapter Authoring
  -> Smoke Test
  -> Registry Promotion
  -> Resume Original Mission
```

这使 lamboo 可以持续扩展新工具和新领域，而不需要为每一种用户说法增加业务专用
分支。高风险能力必须经过批准、锁定版本、隔离安装、审计和回滚检查。

### AgentTeams 协作

`packages/agentteams-adapter` 将 lamboo 的 Mission、动态选人结果、工作包、上下文、
状态和产物映射到 AgentTeams/HiClaw。AgentTeams 负责真实团队协作，lamboo 保留
业务计划、能力治理、QA 和交付协议。

AgentTeams 不是旁路演示：团队状态和执行事件会回写同一条 Mission Trace，最终
完成状态仍由真实工具结果、产物与 QA 证据决定。

### Verifier、QA 与真实交付

Plan Verifier 在执行前检查计划是否自洽、安全并且可实现；QA Agent 在执行后检查
真实结果。系统会验证：

- 文件是否确实存在、可打开且格式正确；
- 网页或应用是否可以运行；
- 外部动作是否获得真实服务回执；
- 研究结果是否满足来源、字段、数量和排序要求；
- 交付内容是否与 CEO 承诺一致；
- 失败、返工、审批和重试是否有完整 Trace。

最终结果通过统一 Deliverable Manifest 交付。只有产物和验证证据成立，CEO 才能
宣布完成。

## 能力边界必须诚实

lamboo 的目标是处理开放式任务，但“通用”不等于伪造能力。

- 缺少账号、密钥、OAuth 或企业平台授权时返回 `needs_config`；
- 高风险外部动作需要人工批准时返回 `approval_required`；
- 工具不可用、验证失败或安全策略不允许时返回 `blocked`；
- Mock 只用于明确的测试环境，不能冒充真实平台调用；
- 新能力必须经过 Skill Runtime 注册和 QA 验证后才能用于生产任务。

因此，lamboo 的能力边界由运行时可用能力、授权和安全策略决定，而不是由一张
静态功能清单决定。

### 公网发布也是老板的当次决策

需要交付公网链接时，CEO 会为本次发布单独询问老板选择公司服务器、Vercel、
Netlify 或 Cloudflare。上一次选择只能作为界面提示，不能自动成为下一次发布的
授权；未配置的平台会先进入配置，不会返回虚假的公网地址。

- 公司服务器适合已配置域名、线路和发布目录的正式业务；
- Vercel、Netlify、Cloudflare 可用于轻量网页和预览，但中国大陆可达性不作保证，
  发布后必须进行实际探测；
- 多人投票、报名和问卷等共享应用必须使用服务端 API、共享持久化和服务端防重复，
  不能把 `localStorage` 当成公司级数据库；
- 若产物与目标平台不兼容，部署适配器会返回明确的 `blocked`/`needs_config`，
  而不是把本地预览或静态页面说成已经上线。

## 混合运行架构

lamboo 采用桌面运行时与云控制平面结合的架构：

- 本地侧处理文件、附件、知识库、生成产物、凭证和 Codex CLI；
- 云端负责账号、授权、套餐、跨设备状态和可选的团队协作；
- 敏感业务数据默认保留在本地；
- 外部服务通过可审计 Connector 和 Skill 接入；
- Commerce、Factory、Service 等 Industry Pack 提供行业上下文与默认模块，但不
  替代 CEO 的动态规划，也不把产品限制成行业关键词路由器。

## 核心代码位置

| 模块 | 作用 |
| --- | --- |
| `server.js` | CEO、Mission、Executor、Deliverable 与产品 API |
| `packages/universal-agent-runtime` | 开放式任务的通用 Agent 执行协议 |
| `packages/organization-runtime` | Agent Identity、动态选人与组织运行状态 |
| `packages/work-package-runtime` | 工作包 DAG、依赖、执行和状态协议 |
| `packages/agentteams-adapter` | Mission 与 AgentTeams/HiClaw 的双向映射 |
| `packages/skill-runtime` | Skill 注册、能力缺口、安装、安全审计与调用 |
| `packages/industry-packs` | 可配置的行业上下文、模块、KPI 与产品蓝图 |
| `packages/hybrid-runtime` | 桌面本地运行时与云控制平面协同 |
| `public/organization-office.js` | AI 原生团队的桌面工作台界面 |

## 可执行 AgentTeams 代码包

仓库本身就是可执行代码包。验收所需的入口、依赖、配置模板、合成样例和脱敏运行
证据均保存在版本库中，不依赖提交者本机的 Google 账号或私有配置。

### 运行入口

| 场景 | 命令 | 说明 |
| --- | --- | --- |
| Web 产品入口 | `npm run dev` | 启动 `server.js`，访问 `http://127.0.0.1:4179` |
| 桌面开发入口 | `npm run desktop:dev` | 启动 Electron 桌面工作台 |
| AgentTeams 离线验收 | `npm run check:agentteams-adapter` | 不需要真实账号，验证 Mission、动态组队、MCP、证据与返工协议 |
| 本地完整协作 | `npm run local:collaboration:start` | 启动 lamboo、AgentTeams/HiClaw 与 Element，要求 Docker Desktop |
| 完整协作健康检查 | `npm run local:collaboration:check` | 检查工作台、Controller、Matrix、MCP、存储与观察器 |

核心适配入口是 [`packages/agentteams-adapter/index.js`](packages/agentteams-adapter/index.js)，
Skill MCP 桥接入口是
[`packages/agentteams-adapter/mcp-bridge.js`](packages/agentteams-adapter/mcp-bridge.js)。完整运行
契约见 [`docs/agentteams-adapter.md`](docs/agentteams-adapter.md)，Mac 本地协作流程见
[`docs/local-collaboration-workbench.md`](docs/local-collaboration-workbench.md)。

### 依赖与配置

- Node.js 20+ 与 npm；
- 仅启动 Web 产品时不要求 Docker；
- 运行完整 AgentTeams/HiClaw 协作时要求 Docker Desktop；
- 可选的真实模型、邮件、Google Workspace、云服务和企业连接器使用各自账号授权；
- 配置从 [`.env.example`](.env.example) 或 [`.env.server.example`](.env.server.example)
  复制到本地 `.env` / `.env.server`，示例文件只保留空值或占位值。

本地 `.env*`、`data/runtime/`、OAuth Token、Google Client Secret、账号邮箱、客户上传、
运行缓存及原始 Provider 响应均由 `.gitignore` 排除。仓库不会内置任何人的 Google
授权；使用者需要在自己的环境中完成授权，凭证只进入本地 Secret Store。

### 样例输入、输出与运行证据

| 内容 | 路径 |
| --- | --- |
| 合成 MissionPlan 输入 | [`examples/agentteams/sample-input.json`](examples/agentteams/sample-input.json) |
| 脱敏 AgentTeams 投影输出 | [`examples/agentteams/sample-output.json`](examples/agentteams/sample-output.json) |
| 样例执行入口 | [`examples/agentteams/run-sample.js`](examples/agentteams/run-sample.js) |
| AgentTeams 脱敏运行证据 | [`validation/evidence/agentteams-live.json`](validation/evidence/agentteams-live.json) |
| QA、返工、审批回放说明 | [`validation/README.md`](validation/README.md) |
| 发布验证说明 | [`docs/product-validation-and-release.md`](docs/product-validation-and-release.md) |

复现样例和安全扫描：

```bash
npm run example:agentteams
npm run check:agentteams-adapter
npm run validation:secret-scan
```

样例与回归数据均为合成数据。真实外部服务未配置时必须返回 `needs_config` 或
`blocked`；任何 `completed` 都必须由 ToolRun、交付物和 QA 证据共同证明。

## 快速启动

环境要求：

- Node.js 20 或更高版本；
- npm；
- 如需运行 AgentTeams/HiClaw，需安装并启动 Docker Desktop；
- 真实模型、云服务和企业连接器按需配置，未配置时系统应明确阻塞。

```bash
git clone https://github.com/3022244459/lamboo.git
cd lamboo
npm ci
cp .env.example .env
npm run dev
```

打开：

```text
http://127.0.0.1:4179
```

真实服务配置可参考 [`REAL_API_SETUP.md`](REAL_API_SETUP.md)，AgentTeams 适配说明
见 [`docs/agentteams-adapter.md`](docs/agentteams-adapter.md)。

## 工程验证

```bash
npm run build
npm test
npm run check:universal-runtime
npm run check:agentteams-adapter
npm run check:skills
```

其中：

- `build` 检查主要运行时、桌面端、云端与脚本入口；
- `test` 执行平台安全、MissionPlan、Skill、组织运行时、行业包和真实用户需求回归；
- `check:universal-runtime` 验证开放式自然语言目标统一通过通用执行协议；
- `check:agentteams-adapter` 验证团队、工作包、上下文、状态和事件映射；
- `check:skills` 验证 Capability Registry 与 Skill Manifest 契约。

需要真实模型、AgentTeams、云服务或企业账号的测试均使用独立的 live smoke 入口，
避免在普通离线回归中伪造外部成功或误消耗额度。

## 设计原则

- 一个统一 `MissionPlan` 协议，而不是一组业务关键词分支；
- 动态组队，而不是固定几个 Agent 表演协作；
- 可复用 Skill，而不是为单个请求增加一次性 Handler；
- 真实产物与外部回执，而不是只有“已完成”的自然语言；
- 独立 QA、失败返工和高风险审批，而不是默认成功；
- 缺少能力或授权时诚实阻塞，而不是伪造连接；
- 行业上下文增强通用核心，但不取代通用核心；
- 用户只描述目标，系统负责把复杂执行过程组织起来。

## 开源与安全

- 开源许可证：[`LICENSE`](LICENSE)
- 贡献指南：[`CONTRIBUTING.md`](CONTRIBUTING.md)
- 安全策略：[`SECURITY.md`](SECURITY.md)
- 第三方依赖与归属：[`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)

提交 Issue 或安全报告时，请勿包含真实客户数据、密钥、Token、Cookie 或企业平台
凭证。
