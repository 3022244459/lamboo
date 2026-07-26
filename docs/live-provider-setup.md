# lamboo 真实 Provider 配置指南（macOS）

目标是让以下两个门禁从 `needs_config` 变为 `passed`：

```bash
npm run validation:alibaba:live
npm run validation:connector:live
```

密钥只写入仓库根目录的 `.env`。不要发到聊天、截图、Git 提交、产品文档或交付物中。

## 0. 准备阿里云账号

登录阿里云并完成控制台要求的实名认证。建议为 lamboo 创建单独的 RAM 程序用户并按最小权限授权，不要使用主账号 AccessKey。

- RAM 控制台：<https://ram.console.aliyun.com/>
- 官方 AccessKey 指南：<https://help.aliyun.com/zh/ram/user-guide/create-an-accesskey-pair>

## 1. SLS Query

### 控制台

1. 打开 SLS 控制台：<https://sls.console.aliyun.com/>
2. 开通日志服务。
3. 新建 Project，例如 `lamboo-runtime-你的UID后6位`。
4. 在 Project 内新建 Logstore，例如 `lamboo-validation`。
5. 为 Logstore 开启全文索引。没有索引时查询会失败。
6. 记下 Project 和 Logstore 名称。

### Mac 安装 CLI

```bash
brew install aliyun-cli
aliyun plugin install --names sls
aliyun version
aliyun sls version
```

按照阿里云 CLI 提示配置 RAM 凭证。推荐浏览器 OAuth；如果账号条件不支持 OAuth，再使用 lamboo 专用 RAM AccessKey。SLS RAM 用户只授予读取索引和查询日志所需权限。

在 `.env` 写入：

```env
ALIYUN_SLS_PROJECT=你的Project名称
ALIYUN_SLS_LOGSTORE=lamboo-validation
```

官方安装说明：<https://help.aliyun.com/en/sls/developer-reference/installation-and-configuration>

## 2. Tablestore Agent Storage

1. 打开 Tablestore 控制台：<https://otsnext.console.aliyun.com/>
2. 创建或选择一个实例。
3. 在实例页面复制：
   - HTTPS Endpoint，例如 `https://实例名.cn-hangzhou.ots.aliyuncs.com`
   - Instance Name
4. 左侧进入 `API Key`，单击 `Create API Key`。Key 只显示一次，立即保存。
5. 确认关联 RAM 用户至少具备 `ots:CallWithBearerToken` 和 `ots:ListKnowledgeBase`。

在 `.env` 写入：

```env
OTS_ENDPOINT=https://你的实例.地域.ots.aliyuncs.com
OTS_INSTANCE_NAME=你的实例名
OTS_API_KEY=只在创建时显示的APIKey
```

官方 API Key 指南：<https://help.aliyun.com/en/tablestore/manage-api-keys>

## 3. IQS Search

1. 打开 IQS 控制台：<https://iqs.console.aliyun.com/>
2. 按页面提示开通信息查询服务。
3. 左侧选择 `概要` 或 `API-Key`。
4. 单击 `创建 API Key`，填写调用方标识，例如 `lamboo-runtime`。
5. 新 Key 可能需要约 5 分钟生效。

在 `.env` 写入：

```env
ALIYUN_IQS_API_KEY=你的IQS_API_Key
```

官方凭证指南：<https://help.aliyun.com/zh/document_detail/2872258.html>

## 4. 企业连接器：阿里云函数计算

这是企业连接器的最小验证路径：Lamboo 向 Function Compute HTTPS 地址发送经过 HMAC 签名、具备幂等键且不包含客户数据的健康检查事件。

1. 打开函数计算控制台：<https://fcnext.console.aliyun.com/>
2. 创建事件函数，运行时选择 Node.js 20，处理程序为 `index.handler`。
3. 将 `ops/validation/enterprise-webhook-receiver-fc.js` 的内容粘贴为 `index.js`。
4. 添加环境变量 `LAMBOO_WEBHOOK_SIGNING_SECRET`，值使用密码生成器创建，建议至少 32 个随机字节。
5. 创建 HTTP Trigger：
   - Method：`POST`
   - Internet URL：启用
   - Authentication：`No Authentication`
6. 此处选择 No Authentication 是因为函数代码会校验 `X-Lamboo-Signature`、时间戳和 nonce；无有效签名的请求会返回 401。
7. 部署后复制 HTTPS 公网 URL。

在本机 `.env` 写入同一个 secret：

```env
ENTERPRISE_WEBHOOK_URL=https://你的函数.fcapp.run
ENTERPRISE_WEBHOOK_SIGNING_SECRET=与函数环境变量完全相同的随机值
ENTERPRISE_CONNECTOR_PROVIDER=Alibaba Cloud Function Compute
```

官方 HTTP Trigger 指南：<https://help.aliyun.com/en/functioncompute/fc/configure-an-http-trigger-for-a-function-and-invoke-the-function-by-using-http-requests>

## 5. 最终验证

重启 Lamboo 后运行：

```bash
npm run validation:alibaba:live
npm run validation:connector:live
npm run validation:verify
```

通过标准：

- 三个阿里云 Skill 都显示 `completed` 和 `realProviderCall: true`。
- 企业连接器显示 HTTP 2xx、`responseAcknowledged: true` 和 `realProviderCall: true`。
- `validation:verify` 最终返回 `status: passed`。
