const REQUIRED_INDUSTRY_PACK_IDS = ["commerce", "manufacturing", "local_service"];

const INDUSTRY_PACKS = [
  {
    id: "commerce",
    editionName: "Lamboo Commerce",
    chineseName: "电商行业蓝图",
    marketPositioning: "面向电商和社交零售公司的多店铺 AI 客服、售后、订单和经营监控系统。",
    primaryBuyer: "电商老板 / 店铺负责人 / 私域运营负责人",
    valuePromise: "少漏单、少差评、少客服重复劳动，把售前售后和经营异常压缩成老板每天能看的清单。",
    defaultEntry: "customer_service",
    defaultModules: [
      "multi_store_ai_inbox",
      "knowledge_driven_auto_reply",
      "after_sales_ticketing",
      "order_logistics_context",
      "inventory_and_refund_watch",
      "owner_daily_exception_report",
    ],
    connectors: [
      "douyin_shop",
      "taobao",
      "jd",
      "pdd",
      "kuaishou",
      "wechat",
      "enterprise_wechat",
      "email",
      "csv_orders",
      "webhook",
    ],
    kpis: [
      "auto_resolution_rate",
      "first_response_time",
      "refund_risk",
      "bad_review_risk",
      "unfollowed_leads",
      "inventory_exceptions",
    ],
    workerFocus: {
      design: "设计多店铺客服台、售后工单、老板一屏经营异常清单。",
      code: "实现店铺连接器、会话中台、订单物流上下文、消息幂等和自动回复执行器。",
      qa: "验证自动回复安全边界、转人工规则、重复回复、Webhook 签名和售后风险。",
      craft: "长期扫描会话、差评风险、退款异常和老板日报，并把客户反馈回流给 CEO。",
    },
    ceoContext: [
      "客户通常不说 Agent，而是说少漏单、少差评、客服不要重复回、每天给我异常清单。",
      "默认不要交付一个需要老板手工填数据的小程序。优先接店铺、邮箱、表格或 Webhook 数据源。",
      "高风险投诉、赔付、差评威胁、平台规则不明确时必须转人工或生成工单。",
    ],
    deliverables: [
      "AI customer service console",
      "after-sales ticket workflow",
      "daily owner exception report",
      "store connector configuration",
    ],
    sellableScenarios: [
      {
        id: "multi_channel_customer_service",
        title: "多渠道客服风险队列",
        ownerOutcome: "把已授权店铺的客服会话压缩成需要转人工的风险和当日待办。",
        processor: "commerce_operations",
        requiredInputGroups: [["conversationRows"]],
        sourceOptions: ["connected_store", "authorized_webhook", "email", "uploaded_table"],
        outputSections: ["risks", "todos"],
        riskTypes: ["customer_service_risk"],
        todoTypes: ["human_handoff"],
        kpis: ["first_response_time", "auto_resolution_rate", "bad_review_risk"],
        acceptanceCriteria: ["每条风险可回溯到真实会话", "高风险会话不得自动承诺赔付", "未授权渠道必须阻断"],
      },
      {
        id: "after_sales_risk_escalation",
        title: "售后风险升级",
        ownerOutcome: "识别赔付、投诉、差评和平台介入风险，生成可审核的售后工单队列。",
        processor: "commerce_operations",
        requiredInputGroups: [["afterSalesRows"]],
        sourceOptions: ["connected_store", "authorized_webhook", "uploaded_table"],
        outputSections: ["risks", "todos"],
        riskTypes: ["after_sales_escalation"],
        todoTypes: ["after_sales_ticket"],
        kpis: ["refund_risk", "bad_review_risk"],
        acceptanceCriteria: ["投诉和赔付威胁必须转人工", "不得在未审批时执行退款或赔付", "每张工单保留订单与会话证据"],
      },
      {
        id: "owner_daily_risk_report",
        title: "老板每日风险报告",
        ownerOutcome: "每天只呈现最重要的库存、退款、差评、线索和商品机会。",
        processor: "commerce_operations",
        requiredInputGroups: [["inventoryRows", "orderRows", "reviewRows", "leadRows", "productRows"]],
        sourceOptions: ["connected_store", "authorized_webhook", "uploaded_table"],
        outputSections: ["risks", "opportunities", "todos"],
        kpis: ["refund_risk", "bad_review_risk", "unfollowed_leads", "inventory_exceptions"],
        acceptanceCriteria: ["风险、机会和待办各不超过 5 条", "数字必须来自当日证据", "报告不得声称未连接店铺的实时状态"],
      },
    ],
    goToMarketProof: [
      "智能客服需求成熟度高，适合先做标准行业模板。",
      "ROI 容易量化：客服人力、响应速度、差评率、退款率、漏单率。",
    ],
    productBlueprint: {
      customerService: {
        summary: "多店铺 AI 客服中台，覆盖售前咨询、订单物流、售后工单、退款退货和老板日报。",
        aiModes: [
          { id: "off", label: "人工接管", description: "AI 不自动回复，只保留知识库和草稿能力。" },
          { id: "draft", label: "AI 草稿", description: "AI 生成建议，客服确认后发送。" },
          { id: "auto", label: "AI 自动", description: "低风险、知识命中明确的问题自动回复。" },
          { id: "auto_high_confidence", label: "高置信自动", description: "只在知识库、订单和物流信息都明确时自动回复。" },
        ],
        stores: [
          { id: "commerce_douyin_flagship", platform: "douyin", platformName: "抖音小店", name: "兰博旗舰店", online: false, aiOn: false, aiMode: "off", conversations: 0, authStatus: "needs_config" },
          { id: "commerce_taobao_data", platform: "taobao", platformName: "淘宝店铺", name: "兰博数码", online: false, aiOn: false, aiMode: "off", conversations: 0, authStatus: "needs_config" },
          { id: "commerce_jd_official", platform: "jd", platformName: "京东店铺", name: "兰博官方店", online: false, aiOn: false, aiMode: "off", conversations: 0, authStatus: "needs_config" },
          { id: "commerce_wechat_life", platform: "wechat", platformName: "微信小店", name: "Lamboo 生活馆", online: false, aiOn: false, aiMode: "off", conversations: 0, authStatus: "needs_config" },
          { id: "commerce_pdd_select", platform: "pdd", platformName: "拼多多店铺", name: "兰博优选", online: false, aiOn: false, aiMode: "off", conversations: 0, authStatus: "needs_config" },
          { id: "commerce_kuaishou_best", platform: "kuaishou", platformName: "快手小店", name: "兰博优品", online: false, aiOn: false, aiMode: "off", conversations: 0, authStatus: "needs_config" },
        ],
        knowledgeCategories: [
          { id: "orders", icon: "order", title: "下单咨询", count: 2, detail: "价格、库存、规格、下单路径、支付状态和发票说明。" },
          { id: "afterSale", icon: "service", title: "售后问题", count: 1, detail: "质量问题、少发错发、补发维修、投诉和售后工单边界。" },
          { id: "logistics", icon: "truck", title: "物流问题", count: 1, detail: "发货时效、运单号、签收异常、改址、拒收和丢件处理。" },
          { id: "product", icon: "product", title: "产品咨询", count: 1, detail: "商品参数、适用场景、规格差异、库存和推荐话术。" },
          { id: "refund", icon: "refund", title: "退款退货", count: 1, detail: "七天无理由、退货地址、凭证要求、退款时效和争议订单处理。" },
          { id: "coupon", icon: "gift", title: "优惠活动", count: 1, detail: "优惠券、满减、会员积分、直播间活动和替代推荐。" },
        ],
        knowledgeArticles: [
          {
            id: "commerce_orders_payment",
            categoryId: "orders",
            title: "下单和支付处理",
            question: "客户如何下单、支付失败或库存不确定时怎么办？",
            answer: "客户可以在商品页选择规格后直接下单，优先引导使用平台内可用支付方式。支付失败时先核对库存、地址、平台支付状态和活动限制，再引导客户重新提交订单；库存不明确时生成 AI 草稿或转人工确认。",
            sampleQuestions: ["这个怎么下单？", "支持哪些支付方式？", "可以开发票吗？"],
            riskRule: "涉及价格承诺、库存不确定、平台支付异常时不要自动承诺，先转人工或生成草稿。",
            tags: ["客服知识", "下单咨询", "支付"],
          },
          {
            id: "commerce_after_sale_boundary",
            categoryId: "afterSale",
            title: "售后工单处理边界",
            question: "商品有问题怎么办？",
            answer: "先安抚客户并收集订单号、问题照片或视频、收货状态，再创建售后工单。涉及赔付、投诉、差评威胁、平台介入或高金额争议时必须转人工，AI 只能提供安抚和资料收集话术。",
            sampleQuestions: ["收到后不合适怎么办？", "质量问题怎么处理？", "缺件可以补发吗？"],
            riskRule: "赔付金额、平台仲裁、差评威胁、投诉升级必须人工处理。",
            tags: ["客服知识", "售后问题", "工单"],
          },
          {
            id: "commerce_logistics_status",
            categoryId: "logistics",
            title: "物流查询和异常处理",
            question: "什么时候发货、运单号是多少、能不能改地址？",
            answer: "优先查询平台订单和物流状态。已发货时回复承运商、运单号和预计到达时间；未发货时说明预计发货窗口；改址、拒收、延迟、丢件等异常需要创建物流工单并通知人工跟进。",
            sampleQuestions: ["什么时候发货？", "运单号是多少？", "能改收货地址吗？"],
            riskRule: "超过承诺时效、丢件、拒收和改址失败要转人工。",
            tags: ["客服知识", "物流问题", "订单"],
          },
          {
            id: "commerce_product_consulting",
            categoryId: "product",
            title: "产品咨询和推荐",
            question: "这个商品适合我吗、有什么规格、主要卖什么？",
            answer: "基于商品参数、适用场景、库存和规格差异回答客户问题。无法从商品库确认的信息，只能给出通用建议并提醒客服确认，不得编造材质、功效、库存或发货承诺。",
            sampleQuestions: ["这个有现货吗？", "哪个规格适合我？", "你们店主要卖什么？"],
            riskRule: "商品参数缺失、功效类承诺和库存不确定时不自动发送。",
            tags: ["客服知识", "产品咨询", "推荐"],
          },
          {
            id: "commerce_refund_policy",
            categoryId: "refund",
            title: "退款退货政策",
            question: "可以退货吗、退款多久到账？",
            answer: "根据平台规则说明退款退货条件、凭证要求、退货地址和预计到账时间。高金额订单、影响二次销售、争议订单或平台介入时转人工审核。",
            sampleQuestions: ["可以退货吗？", "退款多久到账？", "退货地址在哪里？"],
            riskRule: "不要主动承诺超出平台规则的赔付、退款速度或特殊补偿。",
            tags: ["客服知识", "退款退货", "售后"],
          },
          {
            id: "commerce_coupon_promotion",
            categoryId: "coupon",
            title: "优惠活动回复",
            question: "今天有优惠吗、有没有券？",
            answer: "优先查询当前店铺活动、优惠券、满减、会员积分和直播间规则。若当前没有有效活动，应礼貌说明并推荐关注店铺、直播间或会员活动，不要编造优惠。",
            sampleQuestions: ["今天有优惠吗？", "有没有券？", "会员有什么活动？"],
            riskRule: "优惠金额、有效期和领取条件必须以平台活动为准。",
            tags: ["客服知识", "优惠活动", "活动"],
          },
        ],
        quickActions: [
          { id: "orderLookup", label: "订单查询", action: "lookup_order" },
          { id: "logisticsLookup", label: "物流查询", action: "lookup_logistics" },
          { id: "afterSaleTicket", label: "售后处理", action: "create_after_sale_ticket" },
          { id: "suggestedReply", label: "推荐话术", action: "generate_suggested_reply" },
        ],
        ownerReportFields: ["差评风险", "退款异常", "未跟进线索", "库存异常", "成交下降"],
      },
    },
  },
  {
    id: "manufacturing",
    editionName: "Lamboo Factory",
    chineseName: "制造业行业蓝图",
    marketPositioning: "面向中小制造企业的订单、物料、质检、设备和交付风险协同系统。",
    primaryBuyer: "工厂老板 / 生产经理 / 供应链负责人",
    valuePromise: "少错单、少缺料、少停机、少延期，把生产现场和办公室信息压缩成可执行风险清单。",
    defaultEntry: "watch_missions",
    defaultModules: [
      "purchase_order_document_reader",
      "production_progress_watch",
      "material_shortage_alert",
      "quality_issue_ticketing",
      "equipment_downtime_signal",
      "delivery_risk_daily_report",
    ],
    connectors: [
      "excel_orders",
      "erp_api",
      "mes_api",
      "wms_api",
      "equipment_gateway",
      "email",
      "enterprise_wechat",
      "webhook",
      "document_intelligence",
    ],
    kpis: [
      "late_delivery_risk",
      "material_shortage_count",
      "equipment_downtime_minutes",
      "quality_issue_count",
      "document_extraction_accuracy",
      "purchase_order_change_count",
    ],
    workerFocus: {
      design: "设计生产风险看板、订单/物料/质检一屏清单和异常处理流程。",
      code: "实现 ERP/MES/WMS/Excel/邮件连接器、文档解析、风险规则和任务通知。",
      qa: "验证 OCR/表格抽取、跨系统字段一致性、重复预警、延期风险判断和审计记录。",
      craft: "按班次或每天扫描异常，推送生产/采购/质检负责人，并沉淀新的异常规则。",
    },
    ceoContext: [
      "制造业客户通常关心订单交付、缺料、设备停机、质检异常和跨部门扯皮。",
      "优先把 PDF/Word/Excel/邮件订单转成结构化数据，再形成异常清单。",
      "涉及生产决策、采购承诺和客户交期时，必须保留审计和人工确认。",
    ],
    deliverables: [
      "production risk dashboard",
      "document extraction workflow",
      "material shortage alerts",
      "quality issue ticket queue",
    ],
    sellableScenarios: [
      {
        id: "document_order_extraction",
        title: "Excel/PDF/订单解析",
        ownerOutcome: "把真实订单、采购单或表格内容转为可回溯的结构化记录。",
        processor: "document_records",
        requiredInputGroups: [["documentRows"]],
        sourceOptions: ["uploaded_document", "authorized_email", "connected_erp"],
        outputSections: ["records", "todos"],
        kpis: ["document_extraction_accuracy", "purchase_order_change_count"],
        acceptanceCriteria: ["每条记录保留文件引用", "不得编造缺失字段", "无法解析的文件必须阻断而不是标记完成"],
      },
      {
        id: "production_exception_monitor",
        title: "生产异常监控",
        ownerOutcome: "把缺料、设备停机和质检异常整理成责任明确的处理队列。",
        processor: "manufacturing_operations",
        requiredInputGroups: [["materials", "equipment", "quality"]],
        sourceOptions: ["uploaded_table", "connected_erp", "connected_mes", "connected_wms", "equipment_gateway"],
        outputSections: ["risks", "todos"],
        riskTypes: ["material_shortage", "equipment_exception", "quality_issue"],
        kpis: ["material_shortage_count", "equipment_downtime_minutes", "quality_issue_count"],
        acceptanceCriteria: ["异常必须指向原始记录", "采购和生产承诺不得自动执行", "重复信号不得重复报警"],
      },
      {
        id: "delivery_risk_report",
        title: "交付风险报告",
        ownerOutcome: "结合订单进度与对账数据，给老板一份可执行的交付风险清单。",
        processor: "manufacturing_operations",
        requiredInputGroups: [["orders", "reconciliation"]],
        sourceOptions: ["uploaded_table", "connected_erp", "connected_mes", "authorized_email"],
        outputSections: ["risks", "todos"],
        riskTypes: ["late_delivery", "reconciliation_mismatch"],
        kpis: ["late_delivery_risk", "purchase_order_change_count"],
        acceptanceCriteria: ["每条延期风险包含订单和进度证据", "客户交期承诺需要人工确认", "不超过 5 条最重要风险"],
      },
    ],
    goToMarketProof: [
      "制造业需求以文档、表格、交付风险和跨部门协同为主，适合本地/混合部署。",
      "ROI 可用延期订单、返工成本、停机时间和人工统计时间衡量。",
    ],
    productBlueprint: {
      factoryOps: {
        summary: "把采购订单、生产进度、物料、质检、设备和交付风险压缩成生产负责人每天可执行的一屏清单。",
        dataSources: [
          { id: "excel_orders", label: "订单 Excel / CSV", status: "needs_config", owner: "生产计划" },
          { id: "erp_api", label: "ERP 订单与物料", status: "needs_config", owner: "信息化" },
          { id: "mes_api", label: "MES 工序进度", status: "needs_config", owner: "车间" },
          { id: "wms_api", label: "WMS 库存", status: "needs_config", owner: "仓库" },
          { id: "email_po", label: "邮件采购订单", status: "needs_config", owner: "业务" },
        ],
        watchTemplates: [
          { id: "late_delivery", title: "交付延期风险", cadence: "每天 08:30", output: "延期订单、责任部门、建议动作" },
          { id: "material_shortage", title: "缺料预警", cadence: "每 2 小时", output: "缺料物料、影响订单、采购跟进人" },
          { id: "quality_issue", title: "质检异常", cadence: "每班次", output: "异常批次、返工原因、责任工序" },
          { id: "equipment_downtime", title: "设备停机", cadence: "实时/每小时", output: "停机设备、影响工序、预计恢复" },
        ],
        documentTypes: ["采购订单", "送货单", "质检报告", "BOM", "客户变更通知"],
        ownerReportFields: ["延期风险", "缺料影响", "质检异常", "停机影响", "订单变更"],
      },
    },
  },
  {
    id: "local_service",
    editionName: "Lamboo Service",
    chineseName: "本地生活行业蓝图",
    marketPositioning: "面向教育培训、门店、房产、本地服务团队的线索、预约、回访和复购自动化系统。",
    primaryBuyer: "门店老板 / 销售负责人 / 教培校区负责人 / 房产经纪团队负责人",
    valuePromise: "少漏客、少忘跟进、少差评，把线索、预约、回访和审批整理成每天能执行的任务。",
    defaultEntry: "customer_service",
    defaultModules: [
      "lead_inbox",
      "appointment_followup",
      "customer_reactivation",
      "review_and_complaint_watch",
      "approval_document_generation",
      "weekly_owner_summary",
    ],
    connectors: [
      "wechat",
      "enterprise_wechat",
      "email",
      "calendar",
      "crm_sheet",
      "pos_export",
      "forms",
      "webhook",
      "document_intelligence",
    ],
    kpis: [
      "missed_leads",
      "followup_sla",
      "appointment_conversion",
      "repeat_purchase_rate",
      "negative_review_count",
      "approval_turnaround_time",
    ],
    workerFocus: {
      design: "设计线索跟进台、预约/回访清单、差评处理和老板周报。",
      code: "实现微信/邮箱/表格/日历/CRM 连接器、提醒规则、文件生成和通知发送。",
      qa: "验证线索去重、跟进 SLA、提醒送达、审批文件生成和隐私边界。",
      craft: "持续扫描未跟进客户、预约变化、差评和员工审批需求，并推送给负责人。",
    },
    ceoContext: [
      "本地生活客户通常不需要复杂系统，而需要不漏客、不忘回访、每天有明确待办。",
      "默认输出一屏任务清单、客户跟进建议和可发送的通知/文件。",
      "涉及客户隐私、员工审批和承诺性话术时必须保留人工确认。",
    ],
    deliverables: [
      "lead follow-up console",
      "appointment and reactivation workflow",
      "review risk report",
      "approval document automation",
    ],
    sellableScenarios: [
      {
        id: "lead_followup",
        title: "线索自动跟进",
        ownerOutcome: "找出超过 SLA 未跟进的线索，生成负责人和建议话术。",
        processor: "service_operations",
        requiredInputGroups: [["customers"]],
        sourceOptions: ["connected_crm", "authorized_wechat", "uploaded_table", "forms"],
        outputSections: ["risks", "opportunities", "todos"],
        riskTypes: ["missed_lead"],
        todoTypes: ["lead_followup"],
        kpis: ["missed_leads", "followup_sla"],
        acceptanceCriteria: ["线索必须去重并保留来源", "发送前必须经过授权和合规检查", "未连接 CRM 时只能使用用户上传的记录"],
      },
      {
        id: "appointment_followup",
        title: "预约自动跟进",
        ownerOutcome: "整理未确认、改期和爽约风险，生成可审核的提醒清单。",
        processor: "service_operations",
        requiredInputGroups: [["appointments"]],
        sourceOptions: ["connected_calendar", "authorized_wechat", "uploaded_table"],
        outputSections: ["risks", "todos"],
        riskTypes: ["appointment_risk"],
        todoTypes: ["appointment_followup"],
        kpis: ["appointment_conversion", "followup_sla"],
        acceptanceCriteria: ["预约状态必须来自日历或上传记录", "提醒不得重复发送", "涉及改期和退费承诺时转人工"],
      },
      {
        id: "owner_daily_action_list",
        title: "老板每日行动清单",
        ownerOutcome: "把漏客、预约、沉睡会员、差评和排班冲突压缩成当日待办。",
        processor: "service_operations",
        requiredInputGroups: [["appointments", "customers", "reviews", "staffShifts"]],
        sourceOptions: ["connected_crm", "connected_calendar", "authorized_wechat", "uploaded_table"],
        outputSections: ["risks", "opportunities", "todos"],
        kpis: ["missed_leads", "appointment_conversion", "repeat_purchase_rate", "negative_review_count"],
        acceptanceCriteria: ["风险、机会和待办各不超过 5 条", "每条行动保留客户或记录引用", "不得声称未连接渠道的实时状态"],
      },
    ],
    goToMarketProof: [
      "本地服务适合轻量定制，客户更关注成交、复购和省人工。",
      "ROI 可用漏客数、到店率、复购率、回访响应和审批处理时长衡量。",
    ],
    productBlueprint: {
      serviceOps: {
        summary: "把线索、预约、回访、差评、审批和复购提醒整理成门店负责人每天可执行的待办系统。",
        leadSources: [
          { id: "wechat", label: "微信 / 企业微信", status: "needs_config", owner: "销售" },
          { id: "forms", label: "表单线索", status: "needs_config", owner: "运营" },
          { id: "crm_sheet", label: "CRM / 表格", status: "needs_config", owner: "主管" },
          { id: "calendar", label: "预约日历", status: "needs_config", owner: "前台" },
          { id: "email", label: "邮箱", status: "needs_config", owner: "行政" },
        ],
        workflowTemplates: [
          { id: "missed_leads", title: "未跟进线索", cadence: "每天 09:00", output: "超过 SLA 的客户、负责人、建议话术" },
          { id: "appointment_followup", title: "预约回访", cadence: "每天 18:00", output: "明日预约、未确认客户、提醒消息" },
          { id: "review_risk", title: "差评与投诉", cadence: "每 30 分钟", output: "差评风险、客户情绪、处理建议" },
          { id: "approval_documents", title: "审批文件", cadence: "按需", output: "请假/证明/盖章文件和发送记录" },
        ],
        knowledgeCategories: ["课程咨询", "价格优惠", "预约改期", "售后投诉", "审批文件", "复购提醒"],
        ownerReportFields: ["漏客数", "回访超时", "预约转化", "差评风险", "审批待处理"],
      },
    },
  },
];

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function normalizeText(value) {
  return String(value || "").toLowerCase();
}

function scorePack(pack, text) {
  const haystack = normalizeText(text);
  const tokenMap = {
    commerce: [
      "电商",
      "店铺",
      "抖音",
      "抖店",
      "淘宝",
      "京东",
      "拼多多",
      "快手",
      "售后",
      "客服",
      "订单",
      "物流",
      "差评",
      "退款",
      "commerce",
      "shop",
      "ecommerce",
    ],
    manufacturing: [
      "制造",
      "工厂",
      "生产",
      "物料",
      "质检",
      "设备",
      "停机",
      "交期",
      "erp",
      "mes",
      "wms",
      "采购",
      "订单变更",
      "factory",
      "manufacturing",
    ],
    local_service: [
      "本地生活",
      "门店",
      "教培",
      "培训",
      "房产",
      "预约",
      "回访",
      "复购",
      "到店",
      "线索",
      "审批",
      "私域",
      "service",
      "local",
      "appointment",
    ],
  };
  return (tokenMap[pack.id] || []).reduce((sum, token) => (haystack.includes(token) ? sum + 1 : sum), 0);
}

function getIndustryPacks() {
  return clone(INDUSTRY_PACKS);
}

function getIndustryPack(id) {
  const pack = INDUSTRY_PACKS.find((item) => item.id === id || item.editionName === id);
  return pack ? clone(pack) : null;
}

function resolveIndustryPackFromText(text, fallbackId = "commerce") {
  const ranked = INDUSTRY_PACKS.map((pack) => ({
    pack,
    score: scorePack(pack, text),
  })).sort((a, b) => b.score - a.score || REQUIRED_INDUSTRY_PACK_IDS.indexOf(a.pack.id) - REQUIRED_INDUSTRY_PACK_IDS.indexOf(b.pack.id));
  const winner = ranked[0];
  if (winner && winner.score > 0) {
    return { pack: clone(winner.pack), score: winner.score, reason: "matched_industry_language" };
  }
  return {
    pack: getIndustryPack(fallbackId) || getIndustryPack("commerce"),
    score: 0,
    reason: "fallback_pack",
  };
}

function buildIndustryCeoContext(packOrId) {
  const pack = typeof packOrId === "string" ? getIndustryPack(packOrId) : clone(packOrId);
  if (!pack) return null;
  return {
    industryPackId: pack.id,
    editionName: pack.editionName,
    chineseName: pack.chineseName,
    positioning: pack.marketPositioning,
    valuePromise: pack.valuePromise,
    defaultEntry: pack.defaultEntry,
    defaultModules: pack.defaultModules,
    connectors: pack.connectors,
    kpis: pack.kpis,
    workerFocus: pack.workerFocus,
    ceoGuidelines: pack.ceoContext,
    deliverables: pack.deliverables,
    productionLoop: productionLoop.productionLoopBlueprint(pack),
  };
}

function buildIndustryProductBlueprint(packOrId) {
  const pack = typeof packOrId === "string" ? getIndustryPack(packOrId) : clone(packOrId);
  if (!pack || !pack.productBlueprint) return null;
  return clone(pack.productBlueprint);
}

function validateIndustryPack(pack) {
  const errors = [];
  if (!pack || typeof pack !== "object") errors.push("pack must be an object");
  if (!pack.id) errors.push("id is required");
  if (!pack.editionName) errors.push("editionName is required");
  if (!pack.marketPositioning) errors.push("marketPositioning is required");
  if (!Array.isArray(pack.defaultModules) || pack.defaultModules.length < 4) errors.push("defaultModules must contain at least 4 modules");
  if (!Array.isArray(pack.connectors) || pack.connectors.length < 5) errors.push("connectors must contain at least 5 connector boundaries");
  if (!Array.isArray(pack.kpis) || pack.kpis.length < 4) errors.push("kpis must contain at least 4 measurable outcomes");
  if (!Array.isArray(pack.sellableScenarios) || pack.sellableScenarios.length !== 3) {
    errors.push("sellableScenarios must contain exactly 3 production scenarios");
  }
  for (const scenario of pack.sellableScenarios || []) {
    if (!scenario.id || !scenario.title || !scenario.ownerOutcome) errors.push("every sellable scenario needs id, title, and ownerOutcome");
    if (!scenario.processor) errors.push(`sellableScenarios.${scenario.id || "unknown"}.processor is required`);
    if (!Array.isArray(scenario.requiredInputGroups) || !scenario.requiredInputGroups.length) errors.push(`sellableScenarios.${scenario.id || "unknown"}.requiredInputGroups is required`);
    if (!Array.isArray(scenario.acceptanceCriteria) || scenario.acceptanceCriteria.length < 3) errors.push(`sellableScenarios.${scenario.id || "unknown"}.acceptanceCriteria must contain at least 3 checks`);
  }
  for (const worker of ["design", "code", "qa", "craft"]) {
    if (!pack.workerFocus || !pack.workerFocus[worker]) errors.push(`workerFocus.${worker} is required`);
  }
  return { ok: errors.length === 0, errors };
}

const demandRuntime = require("./demand-runtime");
const complaintClosure = require("./complaint-closure");
const closureRuntime = require("./closure-runtime");
const productionLoop = require("./production-loop");

module.exports = {
  REQUIRED_INDUSTRY_PACK_IDS,
  getIndustryPacks,
  getIndustryPack,
  resolveIndustryPackFromText,
  buildIndustryCeoContext,
  buildIndustryProductBlueprint,
  validateIndustryPack,
  ...demandRuntime,
  ...complaintClosure,
  ...closureRuntime,
  ...productionLoop,
};
