# lamboo 本地协作工作台

lamboo 可以在一台 Mac 上完整运行工作台、AgentTeams、HiClaw Worker 和 Element 协作房间，不依赖云端计算资源。

## 一键启动

在项目根目录执行：

```bash
npm run local:collaboration:start
```

启动命令会依次完成：

1. 检查 Docker Desktop；未启动时尝试打开并等待就绪。
2. 创建或复用独立的本地协作数据文件。
3. 启动现有的 HiClaw Controller、Manager 和本地控制器代理。
4. 通过 Controller 退役已完成 Mission 的 Team，并停止其旧 Worker；保留 Matrix 房间、交付物和 lamboo 审计记录，需要时可由保存的 MissionPlan 重新创建 Team。
5. 检查 Controller 是否残留异常数量的旧调度进程；仅在异常时重启 Controller，保留 Docker Volume、Matrix 房间和 Mission 状态。
6. 通过 MinIO 就绪接口连续检查文件存储，并连续检查 AI 网关端口，确认稳定后继续。
7. 以当前工作区源码运行构建检查，确保展示的不是旧版本。
8. 配置固定版本的 AgentTeams Runtime 和 lamboo Skill Runtime MCP。
9. 启动只监听 `127.0.0.1:4179` 的 lamboo。
10. 启动本地 Team 房间观察器；每当新的 `lamboo-mission-*` Team 创建后，自动邀请 Manager 并加入对应 Element 房间。
11. 检查 lamboo、Element、Matrix、Controller、文件存储、AI 网关、MCP 和房间观察器运行状态。
12. 自动打开 lamboo 工作台和 Element。

本地地址：

- lamboo：`http://127.0.0.1:4179`
- Element：`http://127.0.0.1:18088`

## 账号与数据隔离

本地协作工作台不复用线上客户工作区。

- 专用账号：`acct_lamboo_agentteams`
- 独立状态文件：`data/runtime/local-collaboration/workflow-data.json`
- 自动登录只在非生产环境启用。
- 自动登录请求必须来自本机回环地址。
- 启动令牌保存在被 Git 忽略的 `data/runtime/`，不会写入源码或浏览器历史。
- 浏览器收到独立的 `HttpOnly` 会话 Cookie。
- Element 与 lamboo 的密钥、Token 和登录信息都不会出现在状态报告中。
- Team 房间观察器只接受回环地址上的 Controller 和 Matrix，不会连接线上客户环境。
- 观察器通过 Team 自己的 Leader 发出邀请；Manager 只获得本地演示 Team 的查看权限，不会读取其他账号或工作区。

第一次建立独立状态文件时，启动器只导入专用协作工作区，不导入其他账号。以后产生的新 Mission、ToolRun 和验收记录都保存在这份独立状态中。

## 工作过程如何对应

在 lamboo 输入一条需要多人协作的目标后：

```text
老板指令
  -> CEO 生成 MissionPlan
  -> lamboo 生成 Work Packages
  -> AgentTeams 创建 Team
  -> Leader 分派 Worker
  -> Worker 通过 MCP 调用 lamboo Skill Runtime
  -> QA 核验 ToolRun、文件和业务结果
  -> lamboo 收回证据并更新 Mission
```

两个窗口各自承担不同作用：

- lamboo 展示老板指令、Mission、员工状态、交付物和最终结果。
- Element 展示 Team 房间中的任务分派、Worker 对话、返工、QA 结论和证据引用。

Element 不是另外一套伪造动画。它显示的是 AgentTeams/HiClaw 在 Matrix 房间中真实产生的协作消息。

新 Mission 创建 Team 后，Manager 会自动加入该房间。Element 左侧房间列表可能保留过去的历史 Team，现场应打开名称和本次 Mission 对应、创建时间最新的 `Team: lamboo-mission-*` 房间。

## 建议使用的现场任务

可以输入一个信息较完整、同时需要分析、制作和验收的目标，例如：

```text
根据我提供的客户投诉、订单和物流信息，判断根因和风险等级，
给出客户回复方案、内部整改清单和老板摘要。
所有事实必须有来源，不能确认的信息要明确标记，最终结果交给 QA 验收。
```

观察顺序：

1. 在 lamboo 查看 CEO 的理解和 MissionPlan。
2. 查看办公室内被激活的员工与工作包状态。
3. 切到 Element，打开最新的 `Team: lamboo-mission-*` 房间。
4. 查看 Leader 分派、Worker 调用和 QA 验收。
5. 回到 lamboo 查看 Mission 状态、交付文件和验收结果。

整个过程可以只在本机完成，不需要临时购买额外云资源。Docker Desktop 必须保持运行，因为 HiClaw Controller、Manager、Worker、Matrix、Element、文件存储和 AI 网关都运行在本地容器中。

## Element 自动观察

正常启动工作台时，房间观察器会自动启动，不需要额外命令。需要单独检查一次现有 Team 房间是否已加入时，可以执行：

```bash
npm run local:collaboration:observe
```

观察器状态保存在：

```text
data/runtime/local-collaboration-observer-status.json
```

该状态文件只记录 Manager 用户 ID、Team 名称、房间 ID 和加入状态，不记录 Matrix Token。

## 健康检查

```bash
npm run local:collaboration:check
```

机器可读的状态同时保存在：

```text
data/runtime/local-collaboration-status.json
```

该文件不包含任何密钥。

健康检查中的 `aiGateway`、`fileStorage` 和 `observer` 必须同时为 `ok: true`。`fileStorage` 使用 MinIO 的真实就绪接口，AI 网关要求连续四次通过端口检查，避免把冷启动或内存不足时的短暂恢复误判为可用。

## 停止

只停止 lamboo，保留 AgentTeams 和 Element：

```bash
npm run local:collaboration:stop
```

停止本次本地协作运行涉及的 lamboo、HiClaw Worker、Controller、Manager 和代理：

```bash
npm run local:collaboration:stop:all
```

停止命令不会删除容器、Docker Volume、Element 消息或本地工作区数据。

## 重新导入专用历史

只有在明确希望放弃本地独立运行期间产生的状态，并从主数据文件重新导入专用工作区时才执行：

```bash
node scripts/local-collaboration-workbench.js start --refresh-data
```

普通启动不会覆盖现有本地协作数据。
