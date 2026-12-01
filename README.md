# 影刀 ShadowBot

把影刀 ShadowBot 云端内置的六个模型接进 magpie。聊天直连 `https://api.winrobot360.com`，不需要 ShadowBot 桌面端，不需要 OpenCode，不访问本机 42500。

## 工作方式

- 基址 `https://api.winrobot360.com`。
- 模型按 id 选路径：`gpt-` 前缀走 `POST /api/rpa-ai/v1/chat/responses`，其余走 `POST /api/rpa-ai/v1/chat/completions`。
- 请求头带 `Authorization: Bearer <token>`、`Content-Type: application/json`、`Accept: application/json`。
- 请求体：`{"roleCode": "copilot", "model": "<模型 id>", "stream": false, "messages": [...]}`。`messages` 沿用 OpenAI 消息数组。
- 不发送 `chatId`、`sessionId`、`appId`。云端允许省略这些字段。
- `gpt-` 模型的响应从 `output` 数组里取 `type: "message"` 或 `role: "assistant"` 的项，再取 `content` 里 `type: "output_text"` 的 `text`。
- 其余模型的响应取 `choices[0].message.content` 与 `message.reasoning_content`。
- 用量优先取标准 `usage`。`responses` 的 `usage` 是 `input_tokens` / `output_tokens` / `total_tokens`。`completions` 没有标准 `usage` 时返回 0。
- HTTP 200 但响应体 `success` 为 `false` 或 `code` 不是 200 时，按云端错误处理，并保留上游 `msg`。
- 云端 401 与 403 映射成 `sign_in_required`。
- 客户端请求 `stream: true` 时，插件先取一次云端非流式结果，再合成 SSE；真实 `model` 与 `usage` 保留在返回里。

ShadowBot 云端在服务端保留固定系统提示词。插件无法删除或修改这段提示词。

## 账号

登录成功后，插件用同一个 token 调 `GET /api/v1/user/info/rich` 读取账号资料。magpie 账号卡片显示 `data.name`（例如 `baijiu666`）。

- `data.gradeName` 是套餐名。`Startup Edition` 显示为「创业版」，其它值原样显示。
- `data.expiredTime` 是套餐到期时间。
- `data.remainDays` 是剩余天数。
- 账号资料接口读不到时，登录仍然成功，账号名回退成 `ShadowBot`。

额度卡片由 `auth.usage` 提供。`plan`、`user`、`until` 来自账号资料接口；`POST /api/v1/trade/wallet/page`（请求体 `{"page":1,"size":50}`）返回的每个积分池各显示一个窗口（`RPA积分`、`增值服务积分`）。六个模型每次对话返回的 `usedChatTimes` / `chatLimitTimes` / `availableChatTimes` 通过 `POST /api/v1/ai/chat/config/query`（请求体 `{"roleCode":"copilot"}`）查询，显示为「AI对话次数」窗口；同时查询 `magic-block`，显示「影刀指令次数」窗口。两套窗口都带下一次刷新时间。剩余次数由 `chatLimitTimes - usedChatTimes` 计算。并发上限为 5。资料与积分用同一个 token 查询，不重复登录。积分或对话额度不可用时只显示能拿到的窗口。读不到资料时返回错误文本，不让宿主崩溃。

## 登录

插件提供三条入口，全部是 oauth 类型。

### 浏览器登录

点「浏览器登录」后，插件用本机 Chromium 内核浏览器打开 ShadowBot 客户端登录页 `https://rpa-client.yingdao.com/login`。你在窗口里手动登录，插件轮询页面 `localStorage` 的 `ACCESS_TOKEN`，同时兼容 `accessToken` 与 `token`。读到非空 token 后，插件用 `deepseek-v4.1-flash` 发一次最小对话请求，校验成功才返回成功。

- 支持的浏览器：Chrome、Edge、Chromium、Brave、Vivaldi、Opera，以及 360 极速/安全、QQ、搜狗、2345、猎豹、UC、夸克等 Windows 常见 Chromium 内核浏览器；macOS 与 Linux 走各自的常见安装路径。
- 找不到浏览器时，用环境变量 `SHADOWBOT_BROWSER` 指向浏览器可执行文件。
- 启动参数带 `--disable-blink-features=AutomationControlled`，避免 `navigator.webdriver` 暴露自动化特征；不带 `--enable-automation`。
- 每次登录都在系统临时目录里新建一个 profile，不复用你日常浏览器的登录态；登录结束、取消或启动失败时关闭浏览器进程并删除这个临时 profile。
- 每次都是新 profile，控制台可能要求手动过一次滑块；按页面提示完成即可。
- 登录窗口关闭、超时（默认 5 分钟）或 token 校验失败时返回明确错误，不伪造成功。
- 登录过程要求能访问 ShadowBot 云端；连不上云端时校验失败并说明原因。

### 从本机导入

本机装过 ShadowBot 桌面端并登录过，就可以一键导入。这只是可选的 token 来源，聊天不使用桌面端。

1. 先读桌面端账号接口 `/api/v1/account/current`，确认 `Data.loggedIn === true`；该接口只返回账号信息，不返回 token。账号标签取 `DisplayName` / `displayName` / `Name` / `userName`。
2. 桌面端没开或没有 token 时，读 CEF 缓存 `%LOCALAPPDATA%\ShadowBot\cef_main\cache\Local Storage\leveldb` 里的 `ACCESS_TOKEN` / `accessToken` / `token`。
3. 再读桌面端日志 `%LOCALAPPDATA%\ShadowBot\log\*.log` 里的 `current token:[...]`。

多个来源出现不同的 token 时全部尝试；每个 token 都查一次账号资料，只有能取到账号名的 token 才导入。桌面端没开、没有任何有效 token 时，提示本机登录态已过期，并建议改用浏览器登录。

本机导入只读文件与本地账号接口，不修改 ShadowBot 的安装、数据或网络设置。

## 多账号

`auth.import` 导入本机找到的所有有效 token，按 token 去重，每条都查账号资料接口取账号名；查不到账号资料的 token 会被过滤。

没有可用凭据时，对话请求返回 `401 sign_in_required`，不发网络请求。`SHADOWBOT_ACCESS_TOKEN` 仍可作为 loader 的兜底凭据，但不再是界面上的登录方式。

## 环境要求

- Node 22.19 及以上（浏览器登录需要内置 `WebSocket`）。
- 浏览器登录需要一个 Chromium 内核浏览器；其余入口不需要。
- 聊天不需要 ShadowBot 桌面端。

## 模型

| 模型 id | 显示名 | 云端路径 |
|---|---|---|
| `deepseek-v4.1-flash` | DeepSeek V4.1 Flash | `/api/rpa-ai/v1/chat/completions` |
| `glm-5.3-flash` | GLM 5.3 Flash | `/api/rpa-ai/v1/chat/completions` |
| `gpt-6-luna` | GPT6 Luna | `/api/rpa-ai/v1/chat/responses` |
| `gpt-6.1-sol` | GPT6.1 Sol | `/api/rpa-ai/v1/chat/responses` |
| `deepseek-v4.1-flash-1017` | DeepSeek V4.1 Flash 1017（经典） | `/api/v1/ai/chat` |
| `deepseek-v4.1-flash-1017-magic` | 影刀指令助手（100 次额度） | `/api/v1/ai/chat`，`roleCode: "magic-block"` |

模型 id 用 OpenCode 的写法，由云端映射到内部模型代码。模型规格与能力位来自模型目录。

## 安装

```bash
magpie plugin add github:baijiu666/magpie-ShadowBot
```

本地调试用仓库路径：

```bash
magpie plugin add <仓库路径>
```

## 自检

在仓库根目录运行：

```bash
node --test
node tools/check.mjs
```

## 设计边界

- 不安装或运行 mitmproxy，不改系统代理，不安装证书，不改 hosts，不抓包。
- 不保存账号密码，不实现账号密码登录。
- 不伪造登录成功，不伪造模型回答。
- 聊天只走云端；本机回环地址只出现在「从本机导入」的凭据读取与浏览器登录的调试端口。
- 不改 ShadowBot 安装、数据与网络设置。
- 仓库与测试里不出现真实 token。

## 待确认

1. 云端校验 token 的语义：现在用 `deepseek-v4.1-flash` 的一次最小对话请求判定，401/403 视为无效。
2. 桌面端账号接口的完整响应结构：当前按 `Data.loggedIn` 与 `Data.AccessToken` 处理，兼容大小写与 `data` 包裹。
3. `completions` 响应只有 `requestCost` / `completionCost` 时的用量换算。
4. 云端流式协议：现在先取完整结果，再聚合成 SSE。
5. 账号资料接口的其它套餐名映射：目前只确认 `Startup Edition` 对应「创业版」，其它值原样显示。
6. `data.expiredTime` 是 `2027-01-01 23:59:59` 形式的本地时间；宿主如何展示这个字符串尚未实测。

## License

MIT
