# Changelog

## 0.8.0

- 移除 RPA 积分池与增值服务积分接口；模型不消耗这两个积分池。
- 用量卡片只显示「AI对话次数」和「影刀指令次数」两套次数。

## 0.7.0

- 新增第六个入口 `deepseek-v4.1-flash-1017-magic`，显示名为「影刀指令助手（100 次额度）」，走 `/api/v1/ai/chat`、`roleCode: "magic-block"`。
- `auth.usage` 同时查询 `copilot`（300 次）和 `magic-block`（100 次）两套额度，分别显示。

## 0.6.0

- 改用独立次数接口 `POST /api/v1/ai/chat/config/query`，请求体 `{roleCode:"copilot"}`，不再靠发对话获取次数。
- `auth.usage` 直接读取 `usedChatTimes`、`chatLimitTimes`、`weeklyQuotaRefreshTime`，剩余次数由 `chatLimitTimes - usedChatTimes` 计算。

## 0.5.2

- AI 对话次数缓存持久化到 `~/.cache/magpie/shadowbot-chat-quota.json`，插件重载或页面刷新后仍能显示最后一次次数。
- 次数窗口显示下一次刷新时间，例如「剩余 280 次 · 12-31 17:55 刷新」。

## 0.5.1

- 并发上限从 1 提升到 5；实测 5 路并发全部 200，10 路有 1 个 504。
- `auth.usage` 没有对话次数缓存时，用一次最小对话请求获取额度并缓存 12 小时。

## 0.5.0

- 新增第五个模型 `deepseek-v4.1-flash-1017`，走 `/api/v1/ai/chat`，使用 `user` / `recordList` 请求体。
- OAuth 登录结果只返回 `access`，不再返回 `key`，避免宿主把账号显示成 API key。

## 0.4.3

- 删除「粘贴平台 token」登录方式，只保留浏览器登录与从本机导入。
- 从本机导入会逐个校验 token，过滤过期凭据，只导入能取到账号资料的账号。
- `auth.usage` 增加「AI对话次数」窗口，显示已用/总量/剩余次数。

## 0.4.2

- 浏览器登录改用个人用户可用的 `https://rpa-client.yingdao.com/login`，并读取 `token` / `accessToken` / `ACCESS_TOKEN`。

## 0.4.1 — 2026-12-01

- 新增 `src/account-info.mjs`：用 token 调 `GET /api/v1/user/info/rich`，返回 `accountId`、`name`、`uuid`、`phone`、`plan`、`expiresAt`、`remainDays`；失败返回空资料。
- 浏览器登录、从本机导入、粘贴平台 token 登录成功后都查账号资料，账号名用 `data.name`；查不到时分别回退 `ShadowBot` 或本机标签。
- 从本机导入与粘贴平台 token 改为 `oauth` 类型；粘贴方式用 `prompts` 收集 token，`authorize(inputs)` 返回流程，`callback` 校验 token 后返回成功。删除环境变量登录方式，`SHADOWBOT_ACCESS_TOKEN` 仍作为 loader 兜底。
- 新增 `auth.usage`：`plan`、`user`、`until` 来自账号资料接口，`Startup Edition` 显示为「创业版」；「增值服务积分」窗口来自 `POST /api/v1/trade/wallet/page`，优先取 `ai-power` 池，找不到时汇总点数。两个查询复用同一个 token，积分查询失败时为 `windows: []`。
- provider 显示名改为「影刀 ShadowBot」；插件图标换成官方 PNG 的 data URI，`package.json` 与 `index.mjs` 两处一致。
- 测试与 `tools/check.mjs` 同步：断言 provider 名称、图标、三条 oauth 登录方式、账号名与 usage；测试使用假 fetch，不访问网络。

## 0.4.0 — 2026-12-01

- 四个模型改为直连云端对话接口：`gpt-` 前缀走 `POST /api/rpa-ai/v1/chat/responses`，`deepseek-v4.1-flash` 与 `glm-5.3-flash` 走 `POST /api/rpa-ai/v1/chat/completions`。
- 请求体改为 `{"roleCode": "copilot", "model": "<模型 id>", "stream": false, "messages": [...]}`，`messages` 沿用 OpenAI 消息数组；删除 `user`、`recordList`、`isDisableProxy`，不发送 `chatId`、`sessionId`、`appId`。
- `parseChatCompletion` 同时解析 `choices[0].message` 与 `output[].content[].text`，返回 `content`、`reasoning`、`finishReason`、`usage`、`model`。
- HTTP 200 但 `success: false` 或 `code` 不是 200 时抛云端错误并保留上游 `msg`；401/403 映射 `sign_in_required`。
- 浏览器登录的 token 校验改用 `deepseek-v4.1-flash` 发最小请求。
- `auth.loader` 把 OpenAI `messages` 原样传给 transport，不再拼成单段 `user`；流式响应保留真实 `model` 与 `usage`。
- 测试覆盖两条云端路径、四种模型路由、两种响应形状与错误映射；`tools/check.mjs` 同步路径与请求字段契约。
- README 写明四个模型、无需桌面端、登录方式、`roleCode: copilot` 与服务端系统提示词无法删除。

## 0.3.0 — 2026-12-01

- `auth.methods` 改为四条：`浏览器登录`（oauth，自动读 token）、`从本机导入`（api + keyless）、`粘贴平台 token`、`读取环境变量`。
- 新增 `src/browser-login.mjs`：用临时 profile 启动 Chromium 内核浏览器打开 `https://console.yingdao.com/user/login`，轮询 `localStorage` 的 `ACCESS_TOKEN` / `accessToken`，读到后用云端 `POST /api/v1/ai/chat` 做一次最小校验；登录结束、取消或启动失败时关闭进程并删除临时 profile。启动参数带 `--disable-blink-features=AutomationControlled`，不带 `--enable-automation`。支持 Windows / macOS / Linux 的常见 Chromium 内核浏览器，可用 `SHADOWBOT_BROWSER` 指定可执行文件。
- 新增 `src/local-import.mjs`：先读桌面端 `GET /api/v1/account/current`（要求 `Data.loggedIn === true`），再回落到 CEF `Local Storage/leveldb` 与桌面端日志；返回 token 与账号标签，多个不同 token 全部返回。
- 新增 `auth.import`：解析多行粘贴的 token 并合并本机来源，按 token 去重，每条带账号标签或序号。
- 凭据归一化支持字符串、`access`、`key`、`token`，去掉 `Bearer ` 前缀与引号；空值返回结构化 `sign_in_required`，提示改用浏览器登录或本机导入。
- `tools/check.mjs` 允许 `src/local-import.mjs` 出现本机账号接口，新增「聊天路径只访问云端基址」「浏览器登录指向控制台登录页」检查，`auth.methods` 契约检查同步更新。
- 新增 `tests/browser-login.test.mjs`、`tests/local-import.test.mjs`、`tests/credential.test.mjs`，覆盖浏览器登录（假 CDP 与假 localStorage，不启动浏览器）、本机导入、多账号导入与无凭据错误。
- README 重写登录说明；移除 `package.json` 里遗留的 opencode 关键词。

## 0.2.0 — 2026-12-01

- 传输层改为直连 ShadowBot 云端：基址 `https://api.winrobot360.com`，对话接口 `POST /api/v1/ai/chat`，鉴权用 `Authorization: Bearer <token>`。
- 移除本机 42500 接口、OpenCode 启动、桌面端账号读取与桌面端导入逻辑。
- `auth.methods` 改为两条临时入口：粘贴平台 token、读取环境变量 `SHADOWBOT_ACCESS_TOKEN`。没有 token 时明确返回 `401 sign_in_required`。
- `auth.loader` 把 OpenAI `messages` 拼成云端 `user`，解析 `choices[0].message.content`、`reasoning_content` 与 `usage`；流式请求返回聚合后的 SSE。
- `createTransport` 支持注入 `fetchImpl`、`token`、`signal` 与 `baseURL`。
- 测试覆盖云端请求形状、响应解析、模型表与未配置 token 错误。

## 0.1.0 — 2026-12-01

- 建立 magpie-ShadowBot 骨架：provider 注册、四个模型、登录入口与 `readShadowBotCredential` 读取边界。
- 未知能力全部为 `false`，未知规格为 `0`；云端地址与对话路径保持为空。
