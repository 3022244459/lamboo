# AgentTeams 可复现样例

该目录只包含合成输入和脱敏输出，不包含真实客户、Google 账号、OAuth Token、
Client Secret 或 Provider 原始响应。

运行：

```bash
npm run example:agentteams
```

`sample-output.json` 是上述命令的固定时间快照。未配置 HiClaw Runtime 时，样例应
明确输出 `needs_config`，同时仍验证 MissionPlan 到动态团队与工作包的投影；它不会
把离线投影冒充为真实外部执行。
