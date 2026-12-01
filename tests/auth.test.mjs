import assert from "node:assert/strict"
import test from "node:test"

import { ShadowBotPlugin } from "../index.mjs"
import { SHADOWBOT_ACCOUNT_INFO_PATH, SHADOWBOT_WALLET_PAGE_PATH } from "../src/account-info.mjs"
import { SHADOWBOT_CONSOLE_LOGIN_URL } from "../src/browser-login.mjs"
import { SHADOWBOT_TOKEN_ENV } from "../src/credential.mjs"
import {
  SHADOWBOT_BASE_URL,
  SHADOWBOT_CHAT_COMPLETIONS_PATH,
  SHADOWBOT_CHAT_RESPONSES_PATH,
} from "../src/transport.mjs"

const OFFLINE_LOCAL_IMPORT = { fetchImpl: null, levelDbDirectories: [], logDirectories: [] }

const hooks = await ShadowBotPlugin({}, { localImportOptions: OFFLINE_LOCAL_IMPORT })

const ACCOUNT_NAMES = new Map([
  ["fake-browser-token", "baijiu666"],
  ["fake-verify-token", "baijiu666"],
  ["fake-desktop-token", "baijiu666"],
  ["fake-paste-token-2", "baijiu666"],
  ["fake-imported-token", "baijiu666"],
  ["fake-usage-token-pools", "baijiu666"],
  ["fake-quota-token", "baijiu666"],
  ["fake-usage-token-wallets", "baijiu666"],
  ["fake-usage-token-failure", "baijiu666"],
])

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  })
}

function completionsPayload(model = "deepseek-v4.1-flash") {
  return {
    model,
    choices: [
      {
        index: 0,
        message: { role: "assistant", content: "云端回答", reasoning_content: "推理过程" },
        finish_reason: "stop",
      },
    ],
    usage: { prompt_tokens: 9, completion_tokens: 4, total_tokens: 13 },
    usedChatTimes: "20",
    chatLimitTimes: "300",
    availableChatTimes: "280",
  }
}

function responsesPayload(model = "gpt-6-luna") {
  return {
    model,
    status: "completed",
    output: [
      {
        type: "message",
        role: "assistant",
        content: [
          { type: "output_text", text: "云端" },
          { type: "output_text", text: "回答" },
        ],
      },
    ],
    usage: { input_tokens: 9, output_tokens: 4, total_tokens: 13 },
  }
}

function accountInfoResponse(token) {
  const accountName = ACCOUNT_NAMES.get(token)
  if (!accountName) return jsonResponse({ error: "账号不存在" }, 404)
  return jsonResponse({
    data: {
      name: accountName,
      uuid: `uuid-${accountName}`,
      phone: "13800000000",
      gradeName: "Startup Edition",
      expiredTime: "2027-01-01 23:59:59",
      remainDays: 396,
    },
  })
}

function walletPayload(walletRecords = defaultWalletRecords()) {
  return { data: walletRecords }
}

function defaultWalletRecords() {
  return [
    {
      walletName: "RPA积分池",
      product: "rpa",
      walletType: 1,
      balanceQuota: 100,
      usableQuota: 100,
      totalPointQuota: 100,
      pointQuotaDOList: [{ pointQuota: 100 }],
    },
    {
      walletName: "AP积分池",
      product: "ai-power",
      walletType: 1,
      balanceQuota: 100,
      usableQuota: 100,
      totalPointQuota: 100,
      pointQuotaDOList: [{ pointQuota: 100 }],
    },
  ]
}

function createCloudFetch(completion = completionsPayload(), wallet = walletPayload()) {
  const calls = []
  const fetchImpl = async (requestUrl, requestInit) => {
    calls.push({ requestUrl, requestInit })
    if (String(requestUrl).endsWith(SHADOWBOT_ACCOUNT_INFO_PATH)) {
      const authorization = new Headers(requestInit?.headers).get("authorization") || ""
      return accountInfoResponse(authorization.replace(/^Bearer\s+/u, ""))
    }
    if (String(requestUrl).endsWith(SHADOWBOT_WALLET_PAGE_PATH)) return jsonResponse(wallet)
    return jsonResponse(completion)
  }
  return { calls, fetchImpl }
}

function createRecorder(payload, status = 200) {
  const calls = []
  return {
    calls,
    fetchImpl: async (requestUrl, requestInit) => {
      calls.push({ requestUrl, requestInit })
      return jsonResponse(payload, status)
    },
  }
}

async function withoutTokenEnvironment(runTest) {
  const originalToken = process.env[SHADOWBOT_TOKEN_ENV]
  delete process.env[SHADOWBOT_TOKEN_ENV]
  try {
    return await runTest()
  } finally {
    if (originalToken === undefined) delete process.env[SHADOWBOT_TOKEN_ENV]
    else process.env[SHADOWBOT_TOKEN_ENV] = originalToken
  }
}

test("入口只导出一个函数", async () => {
  const pluginModule = await import("../index.mjs")
  const exportedFunctions = Object.entries(pluginModule).filter(([, exportedValue]) => typeof exportedValue === "function")
  assert.deepEqual(
    exportedFunctions.map(([exportName]) => exportName),
    ["ShadowBotPlugin"],
  )
})

test("config 注册云端 provider 与静态模型表；已有配置不覆盖", async () => {
  const providerConfig = {}
  await hooks.config(providerConfig)
  const providerDeclaration = providerConfig.provider.shadowbot
  assert.equal(providerDeclaration.name, "影刀 ShadowBot")
  assert.equal(providerDeclaration.npm, "@ai-sdk/openai-compatible")
  assert.equal(providerDeclaration.api, SHADOWBOT_BASE_URL)
  assert.equal(Object.keys(providerDeclaration.models).length, 4)
  for (const modelRecord of Object.values(providerDeclaration.models)) {
    assert.equal(modelRecord.api.url, SHADOWBOT_BASE_URL)
  }

  const customConfig = { provider: { shadowbot: { name: "自定义", models: { custom: { id: "custom" } } } } }
  await hooks.config(customConfig)
  assert.equal(customConfig.provider.shadowbot.name, "自定义")
  assert.deepEqual(Object.keys(customConfig.provider.shadowbot.models), ["custom"])
})

test("auth 提供浏览器登录、从本机导入、粘贴 token 三个 oauth 入口", () => {
  assert.equal(hooks.auth.provider, "shadowbot")
  assert.match(hooks.auth.icon, /^data:image\/png;base64,/u)
  assert.equal(hooks.auth.maxConcurrency, 1)
  assert.deepEqual(
    hooks.auth.methods.map((methodEntry) => methodEntry.type),
    ["oauth", "oauth", "oauth"],
  )
  assert.equal(hooks.auth.methods.length, 3)
  assert.equal(hooks.auth.methods[0].label, "浏览器登录")
  assert.equal(typeof hooks.auth.methods[0].authorize, "function")
  assert.equal(hooks.auth.methods[1].label, "从本机导入")
  assert.equal(typeof hooks.auth.methods[1].authorize, "function")
  assert.equal(hooks.auth.methods[2].label, "粘贴平台 token")
  assert.equal(typeof hooks.auth.methods[2].authorize, "function")
  assert.deepEqual(hooks.auth.methods[2].prompts.map((promptEntry) => promptEntry.key), ["token"])
  assert.equal(typeof hooks.auth.import, "function")
  assert.equal(typeof hooks.auth.usage, "function")
})

test("浏览器登录返回 oauth 描述，回调把带账号名的结果交给宿主", async () => {
  const receivedOptions = []
  const cloudFetch = createCloudFetch()
  const browserHooks = await ShadowBotPlugin({}, {
    fetchImpl: cloudFetch.fetchImpl,
    browserLoginImpl: async (loginOptions) => {
      receivedOptions.push(loginOptions)
      assert.equal(typeof loginOptions.verifyToken, "function")
      return {
        type: "success",
        access: "fake-browser-token",
        key: "fake-browser-token",
        expires: 0,
        accountId: "浏览器登录",
      }
    },
  })

  const loginDescriptor = await browserHooks.auth.methods[0].authorize()
  assert.equal(loginDescriptor.url, SHADOWBOT_CONSOLE_LOGIN_URL)
  assert.equal(loginDescriptor.method, "auto")
  assert.equal(loginDescriptor.opened, true)
  assert.match(loginDescriptor.instructions, /登录/u)
  assert.equal(typeof loginDescriptor.close, "function")
  assert.equal(typeof loginDescriptor.callback, "function")

  const loginResult = await loginDescriptor.callback()
  assert.equal(loginResult.type, "success")
  assert.equal(loginResult.key, "fake-browser-token")
  assert.equal(loginResult.access, "fake-browser-token")
  assert.equal(loginResult.expires, 0)
  assert.equal(loginResult.accountId, "baijiu666")
  assert.equal(loginResult.metadata.plan, "创业版")
  assert.equal(loginResult.metadata.expiresAt, "2027-01-01 23:59:59")
  assert.equal(loginResult.metadata.remainDays, 396)
  assert.equal(receivedOptions.length, 1)
})

test("浏览器登录查不到账号资料时回退 ShadowBot，不伪造账号名", async () => {
  const browserHooks = await ShadowBotPlugin({}, {
    fetchImpl: createCloudFetch().fetchImpl,
    browserLoginImpl: async () => ({
      type: "success",
      access: "fake-unknown-token",
      key: "fake-unknown-token",
      expires: 0,
      accountId: "浏览器登录",
    }),
  })
  const loginDescriptor = await browserHooks.auth.methods[0].authorize()
  const loginResult = await loginDescriptor.callback()
  assert.equal(loginResult.type, "success")
  assert.equal(loginResult.accountId, "ShadowBot")
  assert.equal(loginResult.metadata.plan, "")
})

test("浏览器登录用 deepseek-v4.1-flash 发最小请求校验 token", async () => {
  const cloudFetch = createCloudFetch()
  let verificationResult = null
  const browserHooks = await ShadowBotPlugin({}, {
    fetchImpl: cloudFetch.fetchImpl,
    browserLoginImpl: async ({ verifyToken }) => {
      verificationResult = await verifyToken("fake-verify-token")
      return { type: "success", access: "fake-verify-token", key: "fake-verify-token", expires: 0 }
    },
  })

  const loginDescriptor = await browserHooks.auth.methods[0].authorize()
  await loginDescriptor.callback()

  assert.deepEqual(verificationResult, { ok: true })
  assert.equal(cloudFetch.calls[0].requestUrl, `${SHADOWBOT_BASE_URL}${SHADOWBOT_CHAT_COMPLETIONS_PATH}`)
  const verificationBody = JSON.parse(cloudFetch.calls[0].requestInit.body)
  assert.equal(verificationBody.model, "deepseek-v4.1-flash")
  assert.deepEqual(verificationBody.messages, [{ role: "user", content: "只回复OK" }])
})

test("浏览器登录失败时回调返回结构化失败，不伪造成功", async () => {
  const browserHooks = await ShadowBotPlugin({}, {
    browserLoginImpl: async () => ({ type: "failed", error: "没有找到 Chromium 内核浏览器" }),
  })
  const loginDescriptor = await browserHooks.auth.methods[0].authorize()
  const loginResult = await loginDescriptor.callback()
  assert.equal(loginResult.type, "failed")
  assert.match(loginResult.error, /没有找到 Chromium 内核浏览器/u)
})

test("从本机导入：桌面端已登录时返回账号名、套餐与全部账号", async () => {
  const localHooks = await ShadowBotPlugin({}, {
    fetchImpl: createCloudFetch().fetchImpl,
    localImportImpl: async () => ({
      ok: true,
      credentials: [
        { token: "fake-desktop-token", label: "测试账号", source: "desktop" },
        { token: "fake-cached-token", label: "本机缓存", source: "leveldb" },
      ],
    }),
  })
  const importFlow = await localHooks.auth.methods[1].authorize()
  assert.equal(importFlow.opened, true)
  assert.equal(typeof importFlow.callback, "function")
  const importResult = await importFlow.callback()
  assert.equal(importResult.type, "success")
  assert.equal(importResult.key, "fake-desktop-token")
  assert.equal(importResult.access, "fake-desktop-token")
  assert.equal(importResult.expires, 0)
  assert.equal(importResult.accountId, "baijiu666")
  assert.equal(importResult.metadata.source, "desktop")
  assert.equal(importResult.metadata.plan, "创业版")
  assert.deepEqual(importResult.accounts, [
    { key: "fake-desktop-token", accountId: "baijiu666" },
    { key: "fake-cached-token", accountId: "本机缓存" },
  ])
})

test("从本机导入：桌面端未打开时明确提示改用浏览器登录", async () => {
  const localHooks = await ShadowBotPlugin({}, {
    fetchImpl: createCloudFetch().fetchImpl,
    localImportOptions: {
      fetchImpl: async () => {
        throw new TypeError("connect ECONNREFUSED")
      },
      levelDbDirectories: [],
      logDirectories: [],
    },
  })
  const importFlow = await localHooks.auth.methods[1].authorize()
  const importResult = await importFlow.callback()
  assert.equal(importResult.type, "failed")
  assert.match(importResult.error, /先启动并登录 ShadowBot/u)
  assert.match(importResult.error, /浏览器登录/u)
  assert.equal(importResult.key, undefined)
})

test("从本机导入：实现抛异常时也返回结构化失败", async () => {
  const localHooks = await ShadowBotPlugin({}, {
    localImportImpl: async () => {
      throw new Error("读取本机登录态失败")
    },
  })
  const importFlow = await localHooks.auth.methods[1].authorize()
  const importResult = await importFlow.callback()
  assert.equal(importResult.type, "failed")
  assert.match(importResult.error, /读取本机登录态失败/u)
})

test("粘贴平台 token 走 oauth 流程，校验后返回账号名", async () => {
  const cloudFetch = createCloudFetch()
  const pasteHooks = await ShadowBotPlugin({}, { fetchImpl: cloudFetch.fetchImpl })
  const pasteFlow = await pasteHooks.auth.methods[2].authorize({ token: "  Bearer fake-verify-token  " })
  assert.equal(pasteFlow.opened, true)
  assert.equal(typeof pasteFlow.callback, "function")
  const pasteResult = await pasteFlow.callback()
  assert.equal(pasteResult.type, "success")
  assert.equal(pasteResult.key, "fake-verify-token")
  assert.equal(pasteResult.access, "fake-verify-token")
  assert.equal(pasteResult.expires, 0)
  assert.equal(pasteResult.accountId, "baijiu666")
  assert.equal(pasteResult.metadata.source, "paste")
  assert.equal(cloudFetch.calls[0].requestUrl, `${SHADOWBOT_BASE_URL}${SHADOWBOT_CHAT_COMPLETIONS_PATH}`)
})

test("粘贴的 token 校验失败或为空时不返回成功", async () => {
  const failingFetch = async (requestUrl) => {
    if (String(requestUrl).endsWith(SHADOWBOT_ACCOUNT_INFO_PATH)) return accountInfoResponse("fake-browser-token")
    return jsonResponse({ error: { message: "token 无效" } }, 401)
  }
  const pasteHooks = await ShadowBotPlugin({}, { fetchImpl: failingFetch })
  const invalidFlow = await pasteHooks.auth.methods[2].authorize({ token: "fake-invalid-token" })
  const invalidResult = await invalidFlow.callback()
  assert.equal(invalidResult.type, "failed")
  assert.equal(invalidResult.key, undefined)

  const emptyFlow = await pasteHooks.auth.methods[2].authorize({})
  const emptyResult = await emptyFlow.callback()
  assert.equal(emptyResult.type, "failed")
  assert.equal(emptyResult.key, undefined)
})

test("auth.import 解析多行粘贴的 token 并合并本机账号，按 token 去重", async () => {
  const localHooks = await ShadowBotPlugin({}, {
    fetchImpl: createCloudFetch().fetchImpl,
    localImportImpl: async () => ({
      ok: true,
      credentials: [
        { token: "fake-paste-token-1", label: "本机账号", source: "desktop" },
        { token: "fake-local-token-3", label: "本机缓存", source: "leveldb" },
      ],
    }),
  })
  const importResults = await localHooks.auth.import("fake-paste-token-1\nBearer fake-paste-token-2\nfake-paste-token-1")
  assert.deepEqual(importResults.map((importResult) => importResult.type), ["success", "success", "success"])
  assert.deepEqual(importResults.map((importResult) => importResult.key), [
    "fake-paste-token-1",
    "fake-paste-token-2",
    "fake-local-token-3",
  ])
  assert.equal(importResults[0].accountId, "粘贴 token 1")
  assert.equal(importResults[1].accountId, "baijiu666")
  assert.equal(importResults[2].accountId, "本机缓存")
  assert.equal(importResults[1].metadata.plan, "创业版")
})

test("auth.import 没有任何来源时返回失败与提示，而不是空成功", async () => {
  const importResults = await hooks.auth.import("")
  assert.equal(importResults.length, 1)
  assert.equal(importResults[0].type, "failed")
  assert.match(importResults[0].error, /先启动并登录 ShadowBot/u)
})

test("auth.methods 不再提供 api 类型与环境变量登录", () => {
  assert.equal(hooks.auth.methods.some((methodEntry) => methodEntry.type === "api"), false)
  assert.equal(
    hooks.auth.methods.some((methodEntry) => String(methodEntry.label || "").includes(SHADOWBOT_TOKEN_ENV)),
    false,
  )
})

test("usage 用同一个 token 查账号资料与积分，返回账号名、套餐与两个积分池", async () => {
  const cloudFetch = createCloudFetch()
  const usageHooks = await ShadowBotPlugin({}, { fetchImpl: cloudFetch.fetchImpl })
  const usageResult = await usageHooks.auth.usage(async () => ({ access: "fake-usage-token-pools" }))
  assert.equal(usageResult.user, "baijiu666")
  assert.equal(usageResult.plan, "创业版")
  assert.equal(usageResult.until, "2027-01-01 23:59:59")
  assert.equal(usageResult.renew, "off")
  assert.equal(usageResult.signIn, "kept")
  assert.deepEqual(usageResult.windows, [
    { name: "RPA积分", used: 0, amount: 100, limit: 100, unit: "积分", display: "100 积分" },
    { name: "增值服务积分", used: 0, amount: 100, limit: 100, unit: "积分", display: "100 积分" },
  ])

  const requestUrls = cloudFetch.calls.map((recordedCall) => String(recordedCall.requestUrl))
  assert.equal(requestUrls.length, 2)
  assert.ok(requestUrls.some((requestUrl) => requestUrl.endsWith(SHADOWBOT_ACCOUNT_INFO_PATH)))
  assert.ok(requestUrls.some((requestUrl) => requestUrl.endsWith(SHADOWBOT_WALLET_PAGE_PATH)))
  for (const recordedCall of cloudFetch.calls) {
    assert.equal(recordedCall.requestInit.headers.get("authorization"), "Bearer fake-usage-token-pools")
  }
  const walletCall = cloudFetch.calls.find((recordedCall) =>
    String(recordedCall.requestUrl).endsWith(SHADOWBOT_WALLET_PAGE_PATH),
  )
  assert.deepEqual(JSON.parse(walletCall.requestInit.body), { page: 1, size: 50 })
})


test("usage 在一次对话后显示 AI 对话次数", async () => {
  const cloudFetch = createCloudFetch()
  const usageHooks = await ShadowBotPlugin({}, { fetchImpl: cloudFetch.fetchImpl })
  const loader = await usageHooks.auth.loader(async () => ({ access: "fake-quota-token" }))
  await loader.fetch("https://placeholder.invalid/v1/chat/completions", {
    method: "POST",
    body: JSON.stringify({ model: "deepseek-v4.1-flash", messages: [{ role: "user", content: "你好" }] }),
  })
  const usageResult = await usageHooks.auth.usage(async () => ({ access: "fake-quota-token" }))
  const chatWindow = usageResult.windows.find((windowEntry) => windowEntry.name === "AI对话次数")
  assert.deepEqual(chatWindow, {
    name: "AI对话次数",
    used: 6.67,
    amount: 20,
    limit: 300,
    unit: "次",
    display: "剩余 280 次",
  })
})

test("usage 按每个钱包分别返回积分窗口，未知类型用钱包名", async () => {
  const cloudFetch = createCloudFetch(completionsPayload(), walletPayload([
    { walletName: "RPA积分池", product: "rpa", pointQuotaDOList: [{ pointQuota: 40 }, { pointQuota: 60 }] },
    { walletName: "其它积分池", product: "other", pointQuotaDOList: [{ pointQuota: 5 }] },
  ]))
  const usageHooks = await ShadowBotPlugin({}, { fetchImpl: cloudFetch.fetchImpl })
  const usageResult = await usageHooks.auth.usage(async () => ({ access: "fake-usage-token-wallets" }))
  assert.deepEqual(usageResult.windows, [
    { name: "RPA积分", used: 0, amount: 100, limit: 100, unit: "积分", display: "100 积分" },
    { name: "其它积分池", used: 0, amount: 5, limit: 5, unit: "积分", display: "5 积分" },
  ])
})

test("积分接口失败时 usage 仍返回账号资料，窗口为空", async () => {
  const cloudFetch = createCloudFetch()
  const fetchImpl = async (requestUrl, requestInit) => {
    if (String(requestUrl).endsWith(SHADOWBOT_WALLET_PAGE_PATH)) return jsonResponse({ error: "积分接口不可用" }, 500)
    return cloudFetch.fetchImpl(requestUrl, requestInit)
  }
  const usageHooks = await ShadowBotPlugin({}, { fetchImpl })
  const usageResult = await usageHooks.auth.usage(async () => ({ access: "fake-usage-token-failure" }))
  assert.equal(usageResult.user, "baijiu666")
  assert.equal(usageResult.plan, "创业版")
  assert.deepEqual(usageResult.windows, [])
})

test("usage 读不到账号资料时返回 error，不让宿主崩溃", async () => {
  await withoutTokenEnvironment(async () => {
    const usageHooks = await ShadowBotPlugin({}, { fetchImpl: createCloudFetch().fetchImpl })
    const missingUsage = await usageHooks.auth.usage(async () => undefined)
    assert.match(missingUsage.error, /SHADOWBOT_ACCESS_TOKEN/u)
    assert.deepEqual(missingUsage.windows, [])

    const offlineUsage = await usageHooks.auth.usage(async () => ({ access: "fake-unknown-token" }))
    assert.match(offlineUsage.error, /账号资料/u)
  })
})

test("loader 仍把 SHADOWBOT_ACCESS_TOKEN 当兜底凭据", async () => {
  await withoutTokenEnvironment(async () => {
    process.env[SHADOWBOT_TOKEN_ENV] = "env-token-value"
    const cloudFetch = createCloudFetch()
    const envHooks = await ShadowBotPlugin({}, { fetchImpl: cloudFetch.fetchImpl })
    const loader = await envHooks.auth.loader(async () => undefined)
    const response = await loader.fetch("https://placeholder.invalid/v1/chat/completions", {
      method: "POST",
      body: JSON.stringify({ model: "deepseek-v4.1-flash", messages: [{ role: "user", content: "你好" }] }),
    })
    assert.equal(response.status, 200)
    assert.equal(cloudFetch.calls[0].requestInit.headers.get("authorization"), "Bearer env-token-value")
  })
})

test("loader 的 /models 不需要 token，直接返回静态目录", async () => {
  const loader = await hooks.auth.loader(async () => undefined)
  const response = await loader.fetch("https://placeholder.invalid/v1/models", { method: "GET" })
  assert.equal(response.status, 200)
  const responseBody = await response.json()
  assert.equal(responseBody.object, "list")
  assert.equal(responseBody.data.length, 4)
  assert.ok(responseBody.data.some((modelRecord) => modelRecord.id === "gpt-6.1-sol"))
})

test("没有 token 时 loader 返回 401 sign_in_required，且不发网络请求", async () => {
  await withoutTokenEnvironment(async () => {
    let requestCount = 0
    const guardedFetch = async () => {
      requestCount += 1
      throw new Error("不应联网")
    }
    const guardedHooks = await ShadowBotPlugin({}, { fetchImpl: guardedFetch })
    const loader = await guardedHooks.auth.loader(async () => undefined)
    assert.equal(loader.baseURL, SHADOWBOT_BASE_URL)

    const response = await loader.fetch("https://placeholder.invalid/v1/chat/completions", {
      method: "POST",
      body: JSON.stringify({ model: "deepseek-v4.1-flash", messages: [{ role: "user", content: "你好" }] }),
    })
    assert.equal(response.status, 401)
    const responseBody = await response.json()
    assert.equal(responseBody.error.code, "sign_in_required")
    assert.match(responseBody.error.message, /SHADOWBOT_ACCESS_TOKEN/u)
    assert.match(responseBody.error.message, /浏览器登录/u)
    assert.equal(requestCount, 0)
  })
})

test("loader 把 OpenAI messages 原样传给云端，并解析 content、reasoning 与 usage", async () => {
  const recorder = createRecorder(completionsPayload("glm-5.3-flash"))
  const cloudHooks = await ShadowBotPlugin({}, { fetchImpl: recorder.fetchImpl })
  const loader = await cloudHooks.auth.loader(async () => ({ access: "token-value" }))
  const requestMessages = [
    { role: "system", content: "你是助手" },
    { role: "user", content: "你好" },
  ]

  const response = await loader.fetch("https://placeholder.invalid/v1/chat/completions", {
    method: "POST",
    body: JSON.stringify({
      model: "glm-5.3-flash",
      stream: false,
      messages: requestMessages,
    }),
  })

  assert.equal(response.status, 200)
  assert.equal(recorder.calls.length, 1)
  assert.equal(recorder.calls[0].requestUrl, `${SHADOWBOT_BASE_URL}${SHADOWBOT_CHAT_COMPLETIONS_PATH}`)
  assert.equal(recorder.calls[0].requestInit.headers.get("authorization"), "Bearer token-value")
  const cloudBody = JSON.parse(recorder.calls[0].requestInit.body)
  assert.deepEqual(Object.keys(cloudBody).sort(), ["messages", "model", "roleCode", "stream"])
  assert.equal(cloudBody.model, "glm-5.3-flash")
  assert.equal(cloudBody.roleCode, "copilot")
  assert.equal(cloudBody.stream, false)
  assert.deepEqual(cloudBody.messages, requestMessages)
  for (const forbiddenField of ["chatId", "sessionId", "appId"]) {
    assert.equal(Object.hasOwn(cloudBody, forbiddenField), false)
  }

  const responseBody = await response.json()
  assert.equal(responseBody.object, "chat.completion")
  assert.equal(responseBody.model, "glm-5.3-flash")
  assert.equal(responseBody.choices[0].message.content, "云端回答")
  assert.equal(responseBody.choices[0].message.reasoning_content, "推理过程")
  assert.deepEqual(responseBody.usage, { prompt_tokens: 9, completion_tokens: 4, total_tokens: 13 })
})

test("四个模型按 gpt 前缀访问对应云端路径，且只访问 api.winrobot360.com", async () => {
  const calls = []
  const dynamicFetch = async (requestUrl, requestInit) => {
    calls.push({ requestUrl, requestInit })
    const requestModel = JSON.parse(requestInit.body).model
    return jsonResponse(requestModel.startsWith("gpt-") ? responsesPayload(requestModel) : completionsPayload(requestModel))
  }
  const cloudHooks = await ShadowBotPlugin({}, { fetchImpl: dynamicFetch })
  const loader = await cloudHooks.auth.loader(async () => ({ access: "token-value" }))
  const modelExpectations = [
    ["deepseek-v4.1-flash", SHADOWBOT_CHAT_COMPLETIONS_PATH],
    ["glm-5.3-flash", SHADOWBOT_CHAT_COMPLETIONS_PATH],
    ["gpt-6-luna", SHADOWBOT_CHAT_RESPONSES_PATH],
    ["gpt-6.1-sol", SHADOWBOT_CHAT_RESPONSES_PATH],
  ]

  for (const [modelId, expectedPath] of modelExpectations) {
    const response = await loader.fetch("https://placeholder.invalid/v1/chat/completions", {
      method: "POST",
      body: JSON.stringify({ model: modelId, messages: [{ role: "user", content: "你好" }] }),
    })
    assert.equal(response.status, 200)
    const responseBody = await response.json()
    assert.equal(responseBody.model, modelId)
    assert.equal(responseBody.choices[0].message.content, "云端回答")
    assert.equal(calls.at(-1).requestUrl, `${SHADOWBOT_BASE_URL}${expectedPath}`)
  }

  assert.equal(calls.length, modelExpectations.length)
  for (const recordedCall of calls) {
    assert.ok(recordedCall.requestUrl.startsWith(`${SHADOWBOT_BASE_URL}/api/rpa-ai/v1/chat/`))
  }
})

test("未设置 stream 时按非流式返回 JSON", async () => {
  const recorder = createRecorder(responsesPayload("gpt-6.1-sol"))
  const cloudHooks = await ShadowBotPlugin({}, { fetchImpl: recorder.fetchImpl })
  const loader = await cloudHooks.auth.loader(async () => ({ key: "token-value" }))

  const response = await loader.fetch("https://placeholder.invalid/v1/chat/completions", {
    method: "POST",
    body: JSON.stringify({
      model: "gpt-6.1-sol",
      messages: [{ role: "user", content: "你好" }],
    }),
  })

  assert.match(response.headers.get("content-type"), /application\/json/u)
  assert.equal(recorder.calls[0].requestUrl, `${SHADOWBOT_BASE_URL}${SHADOWBOT_CHAT_RESPONSES_PATH}`)
  const responseBody = await response.json()
  assert.equal(responseBody.choices[0].message.content, "云端回答")
  assert.deepEqual(responseBody.usage, { prompt_tokens: 9, completion_tokens: 4, total_tokens: 13 })
})

test("stream 请求返回聚合后的 SSE，并保留真实 model 与 usage", async () => {
  const recorder = createRecorder(completionsPayload("glm-5.3-flash"))
  const cloudHooks = await ShadowBotPlugin({}, { fetchImpl: recorder.fetchImpl })
  const loader = await cloudHooks.auth.loader(async () => ({ key: "token-value" }))

  const response = await loader.fetch("https://placeholder.invalid/v1/chat/completions", {
    method: "POST",
    body: JSON.stringify({
      model: "glm-5.3-flash",
      stream: true,
      messages: [{ role: "user", content: "你好" }],
    }),
  })

  assert.equal(response.headers.get("content-type"), "text/event-stream; charset=utf-8")
  const eventText = await response.text()
  assert.match(eventText, /data: \[DONE\]/u)
  const chunks = eventText
    .split("\n\n")
    .filter((eventLine) => eventLine.startsWith("data: {"))
    .map((eventLine) => JSON.parse(eventLine.slice("data: ".length)))
  assert.equal(chunks.length, 2)
  assert.equal(chunks[0].model, "glm-5.3-flash")
  assert.equal(chunks[0].choices[0].delta.content, "云端回答")
  assert.equal(chunks[0].choices[0].delta.reasoning_content, "推理过程")
  assert.equal(chunks[1].choices[0].finish_reason, "stop")
  assert.deepEqual(chunks[1].usage, { prompt_tokens: 9, completion_tokens: 4, total_tokens: 13 })
})

test("未知模型返回 404 model_not_found，未知路径返回 501", async () => {
  const cloudHooks = await ShadowBotPlugin({}, { fetchImpl: createRecorder(completionsPayload()).fetchImpl })
  const loader = await cloudHooks.auth.loader(async () => ({ access: "token-value" }))

  const unknownModelResponse = await loader.fetch("https://placeholder.invalid/v1/chat/completions", {
    method: "POST",
    body: JSON.stringify({ model: "no-such-model", messages: [{ role: "user", content: "你好" }] }),
  })
  assert.equal(unknownModelResponse.status, 404)
  const unknownModelBody = await unknownModelResponse.json()
  assert.equal(unknownModelBody.error.code, "model_not_found")

  const unknownPathResponse = await loader.fetch("https://placeholder.invalid/v1/other", { method: "GET" })
  assert.equal(unknownPathResponse.status, 501)
  const unknownPathBody = await unknownPathResponse.json()
  assert.equal(unknownPathBody.error.code, "not_implemented")
})

test("云端 401 时 loader 返回 401 sign_in_required", async () => {
  const recorder = createRecorder({ error: { message: "token 已过期" } }, 401)
  const cloudHooks = await ShadowBotPlugin({}, { fetchImpl: recorder.fetchImpl })
  const loader = await cloudHooks.auth.loader(async () => ({ access: "expired-token" }))

  const response = await loader.fetch("https://placeholder.invalid/v1/chat/completions", {
    method: "POST",
    body: JSON.stringify({ model: "deepseek-v4.1-flash", messages: [{ role: "user", content: "你好" }] }),
  })

  assert.equal(response.status, 401)
  const responseBody = await response.json()
  assert.equal(responseBody.error.code, "sign_in_required")
  assert.match(responseBody.error.message, /token 已过期/u)
})

test("HTTP 200 但 success 为 false 时 loader 返回 502 并保留 msg", async () => {
  const recorder = createRecorder({ success: false, code: 500, msg: "模型暂时不可用" })
  const cloudHooks = await ShadowBotPlugin({}, { fetchImpl: recorder.fetchImpl })
  const loader = await cloudHooks.auth.loader(async () => ({ access: "token-value" }))

  const response = await loader.fetch("https://placeholder.invalid/v1/chat/completions", {
    method: "POST",
    body: JSON.stringify({ model: "gpt-6-luna", messages: [{ role: "user", content: "你好" }] }),
  })

  assert.equal(response.status, 502)
  const responseBody = await response.json()
  assert.equal(responseBody.error.code, "upstream_error")
  assert.match(responseBody.error.message, /模型暂时不可用/u)
})

test("从本机导入的 token 与浏览器登录的 token 都能直接用于云端对话", async () => {
  const cloudFetch = createCloudFetch()
  const localHooks = await ShadowBotPlugin({}, {
    fetchImpl: cloudFetch.fetchImpl,
    localImportOptions: {
      fetchImpl: async () =>
        jsonResponse({ Data: { loggedIn: true, AccessToken: "fake-imported-token", DisplayName: "导入账号" } }),
      levelDbDirectories: [],
      logDirectories: [],
    },
  })
  const importFlow = await localHooks.auth.methods[1].authorize()
  const importResult = await importFlow.callback()
  assert.equal(importResult.type, "success")
  assert.equal(importResult.accountId, "baijiu666")

  const loader = await localHooks.auth.loader(async () => ({ key: importResult.key }))
  const response = await loader.fetch("https://placeholder.invalid/v1/chat/completions", {
    method: "POST",
    body: JSON.stringify({ model: "deepseek-v4.1-flash", messages: [{ role: "user", content: "你好" }] }),
  })
  assert.equal(response.status, 200)
  const chatCall = cloudFetch.calls.find((recordedCall) => String(recordedCall.requestUrl).endsWith(SHADOWBOT_CHAT_COMPLETIONS_PATH))
  assert.equal(chatCall.requestInit.headers.get("authorization"), "Bearer fake-imported-token")
})

test("provider.models 返回静态目录", async () => {
  const models = await hooks.provider.models(undefined, {})
  assert.deepEqual(Object.keys(models), ["deepseek-v4.1-flash", "glm-5.3-flash", "gpt-6-luna", "gpt-6.1-sol"])
})
