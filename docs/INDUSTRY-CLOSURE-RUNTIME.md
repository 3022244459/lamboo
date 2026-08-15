# lamboo 行业闭环运行协议

## 目标

第五阶段把三个 Industry Pack 从行业文案升级为可重复验收的老板业务结果。场景由已购买的 Industry Pack 注册表和显式 `scenarioId` 绑定，不通过老板输入中的关键词选择处理器。

统一执行链路是：

```text
老板自然语言目标
  -> CEO Brain 选择当前 Industry Pack 已声明的场景
  -> MissionPlan.industryContext
  -> Plan Verifier 校验版本权益、场景和来源证据
  -> industry_scenario_delivery Worker
  -> 独立 artifact_verification QA
  -> Deliverable Manifest
  -> Mission completed
```

## 九个可销售场景

| Industry Pack | 场景 | 老板收到的结果 |
|---|---|---|
| Lamboo Commerce | 多渠道客服 | 高风险会话和人工接手清单 |
| Lamboo Commerce | 售后风险升级 | 投诉、差评和补偿威胁的处理优先级 |
| Lamboo Commerce | 老板每日风险报告 | 库存、退款、差评和待跟进重点 |
| Lamboo Factory | Excel/PDF/订单解析 | 带来源定位的订单字段清单 |
| Lamboo Factory | 生产异常监控 | 缺料、停机和质量异常清单 |
| Lamboo Factory | 交付风险报告 | 延期订单和对账差异优先级 |
| Lamboo Service | 线索跟进 | 超时未跟进的高意向客户名单 |
| Lamboo Service | 预约跟进 | 未确认或改期预约清单 |
| Lamboo Service | 老板每日行动清单 | 预约、线索、差评和排班冲突重点 |

## 可信边界

- 有实际记录且有 `sourceRefs` 时，运行时才能生成完成态报告。
- 缺少记录时返回 `needs_config / INDUSTRY_SCENARIO_INPUT_REQUIRED`。
- 有记录但没有来源证据时返回 `blocked / INDUSTRY_SCENARIO_EVIDENCE_REQUIRED`。
- 当前账号购买的 Industry Pack 与计划不一致时返回 `INDUSTRY_PACK_ENTITLEMENT_MISMATCH`。
- 场景不在注册表时返回 `INDUSTRY_SCENARIO_NOT_REGISTERED`。
- 报告生成本身不发送消息、不修改 CRM/ERP/店铺、不退款，也不承诺补偿；这些外部写操作必须由单独的已授权 Skill 执行并留下服务商回执。
- 抖音、淘宝、京东、拼多多、快手、微信、ERP、CRM 等未完成官方授权时，真实数据接入仍为 `needs_config` 或 `blocked`。老板上传的表格和文档可以作为可追溯的第一版数据来源。

## 回归门禁

版本化老板需求集位于 `validation/industry-closure-demand-set.json`，覆盖九个场景。每个用例必须产生生产 Worker ToolRun、独立 QA ToolRun、校验通过的 Deliverable Manifest 和完成态 Mission 生命周期。

```bash
npm run check:industry-packs
npm run check:industry-demands
npm run check:industry-closure
npm run trust:release-gate
```

添加新行业或新场景时，应扩展 Industry Pack 注册数据、复用领域处理器和通用 Mission 协议。不得通过 `if 用户提到某词` 增加业务 Handler 来绕过场景注册、能力检查或 QA。
