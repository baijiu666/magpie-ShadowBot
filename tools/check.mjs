#!/usr/bin/env node

import fileSystem from "node:fs"
import path from "node:path"
import operatingSystem from "node:os"
import { fileURLToPath, pathToFileURL } from "node:url"

process.env.MAGPIE_SHADOWBOT_QUOTA_CACHE = path.join(operatingSystem.tmpdir(), `shadowbot-quota-check-${process.pid}.json`)

const REPOSITORY_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..")
const repositoryPath = (relativePath) => path.join(REPOSITORY_ROOT, relativePath)
const readRepositoryFile = (relativePath) => fileSystem.readFileSync(repositoryPath(relativePath), "utf8")
const repositoryPathExists = (relativePath) => fileSystem.existsSync(repositoryPath(relativePath))

const LINE_COMMENT_MARK = "/" + "/"
const BLOCK_COMMENT_OPEN = "/" + "*"
const BLOCK_COMMENT_CLOSE = "*" + "/"

let failureCount = 0
const checkPassed = (title) => console.log(`✓ ${title}`)
const checkFailed = (title) => {
  failureCount += 1
  console.log(`✗ ${title}`)
}

const sourceModulePaths = fileSystem
  .readdirSync(repositoryPath("src"))
  .filter((sourceFileName) => sourceFileName.endsWith(".mjs"))
  .map((sourceFileName) => `src/${sourceFileName}`)

const toolFilePaths = fileSystem
  .readdirSync(repositoryPath("tools"))
  .filter((toolFileName) => toolFileName.endsWith(".mjs"))
  .map((toolFileName) => `tools/${toolFileName}`)

const testFilePaths = fileSystem
  .readdirSync(repositoryPath("tests"))
  .filter((testFileName) => testFileName.endsWith(".mjs"))
  .map((testFileName) => `tests/${testFileName}`)

const codeFilePaths = ["index.mjs", ...sourceModulePaths, ...toolFilePaths, ...testFilePaths]

const { MODEL_DEFS } = await import(pathToFileURL(repositoryPath("src/models.mjs")).href)
const { SHADOWBOT_TOKEN_ENV } = await import(pathToFileURL(repositoryPath("src/credential.mjs")).href)
const { SHADOWBOT_CONSOLE_LOGIN_URL, SHADOWBOT_TOKEN_STORAGE_KEYS } = await import(
  pathToFileURL(repositoryPath("src/browser-login.mjs")).href
)
const { LOCAL_IMPORT_HINT } = await import(pathToFileURL(repositoryPath("src/local-import.mjs")).href)
const { SHADOWBOT_ACCOUNT_INFO_PATH, SHADOWBOT_CHAT_QUOTA_PATH, SHADOWBOT_WALLET_PAGE_PATH } = await import(
  pathToFileURL(repositoryPath("src/account-info.mjs")).href
)
const { SHADOWBOT_BASE_URL, SHADOWBOT_CHAT_COMPLETIONS_PATH, SHADOWBOT_CHAT_RESPONSES_PATH, SHADOWBOT_NATIVE_CHAT_PATH, SHADOWBOT_ROLE_CODE, chatPathForModel } = await import(
  pathToFileURL(repositoryPath("src/transport.mjs")).href
)

const CHECK_ACCOUNT_PROFILE = {
  data: {
    name: "baijiu666",
    uuid: "check-uuid",
    phone: "13800000000",
    gradeName: "Startup Edition",
    expiredTime: "2027-01-01 23:59:59",
    remainDays: 396,
  },
}
const CHECK_COMPLETION_PAYLOAD = {
  model: "deepseek-v4.1-flash",
  choices: [{ message: { role: "assistant", content: "OK" }, finish_reason: "stop" }],
}
const CHECK_WALLET_PAYLOAD = {
  data: [
    { walletName: "RPA积分池", product: "rpa", totalPointQuota: 100, pointQuotaDOList: [{ pointQuota: 100 }] },
    { walletName: "AP积分池", product: "ai-power", totalPointQuota: 100, pointQuotaDOList: [{ pointQuota: 100 }] },
  ],
}

function createCheckFetch(accountInfoCalls = [], walletCalls = [], quotaCalls = []) {
  return async (requestUrl, requestInit) => {
    if (String(requestUrl).endsWith(SHADOWBOT_ACCOUNT_INFO_PATH)) {
      accountInfoCalls.push({ requestUrl, requestInit })
      return Response.json(CHECK_ACCOUNT_PROFILE)
    }
    if (String(requestUrl).endsWith(SHADOWBOT_WALLET_PAGE_PATH)) {
      walletCalls.push({ requestUrl, requestInit })
      return Response.json(CHECK_WALLET_PAYLOAD)
    }
    if (String(requestUrl).endsWith(SHADOWBOT_CHAT_QUOTA_PATH)) {
      quotaCalls.push({ requestUrl, requestInit })
      const roleCode = JSON.parse(requestInit?.body || "{}").roleCode
      const quotaData =
        roleCode === "magic-block"
          ? { usedChatTimes: "60", chatLimitTimes: "100", weeklyQuotaRefreshTime: "2026-12-08 17:55:01" }
          : { usedChatTimes: "20", chatLimitTimes: "300", weeklyQuotaRefreshTime: "2026-12-31 17:55:01" }
      return Response.json({ code: 200, success: true, data: quotaData })
    }
    return Response.json(CHECK_COMPLETION_PAYLOAD)
  }
}

const packageManifest = JSON.parse(readRepositoryFile("package.json"))

{
  const manifestProblems = []
  if (packageManifest.name !== "@baijiu666/magpie-shadowbot") manifestProblems.push("package name 应为 @baijiu666/magpie-shadowbot")
  if (!packageManifest.version) manifestProblems.push("缺 version")
  if (packageManifest.type !== "module") manifestProblems.push('type 必须是 "module"')
  if (packageManifest.main !== "./index.mjs") manifestProblems.push("main 必须是 ./index.mjs")
  if (packageManifest.exports !== "./index.mjs") manifestProblems.push("exports 必须是 ./index.mjs")
  if (packageManifest.license !== "MIT") manifestProblems.push("license 必须是 MIT")
  if (!packageManifest.engines?.node) manifestProblems.push("缺 engines.node")
  if (packageManifest.magpie?.name !== "影刀 ShadowBot") manifestProblems.push("magpie.name 必须是 影刀 ShadowBot")
  if (!packageManifest.magpie?.icon?.startsWith("data:image/png;base64,")) {
    manifestProblems.push("magpie.icon 必须是官方 PNG 的 data URI")
  }
  if (!Number.isInteger(packageManifest.magpie?.maxConcurrency) || packageManifest.magpie.maxConcurrency <= 0) {
    manifestProblems.push("magpie.maxConcurrency 必须是正整数")
  }

  const packagedFiles = packageManifest.files || []
  const unpackagedModules = sourceModulePaths.filter(
    (modulePath) => !packagedFiles.some((packagedEntry) => packagedEntry === "src/" || packagedEntry === modulePath),
  )
  if (unpackagedModules.length) manifestProblems.push(`package.json.files 没覆盖：${unpackagedModules.join(", ")}`)
  for (const requiredFile of ["index.mjs", "README.md", "CHANGELOG.md", "LICENSE"]) {
    if (!packagedFiles.includes(requiredFile)) manifestProblems.push(`files 少了 ${requiredFile}`)
    if (!repositoryPathExists(requiredFile)) manifestProblems.push(`仓库里缺 ${requiredFile}`)
  }
  if (packagedFiles.includes("src/") === false && sourceModulePaths.length > 0) manifestProblems.push("files 缺 src/")

  if (manifestProblems.length) manifestProblems.forEach(checkFailed)
  else checkPassed(`package.json 契约完整，打包覆盖 ${sourceModulePaths.length} 个源码模块`)
}

const pluginModule = await import(pathToFileURL(repositoryPath("index.mjs")).href)
const exportedFunctions = Object.entries(pluginModule).filter(([, exportedValue]) => typeof exportedValue === "function")

let pluginHooks = null
let pluginFactory = null
{
  if (exportedFunctions.length !== 1) {
    checkFailed(`入口只能导出一个函数，现在有 ${exportedFunctions.length} 个`)
  } else {
    const [exportName, exportedFactory] = exportedFunctions[0]
    if (exportName !== "ShadowBotPlugin") checkFailed(`入口函数名应为 ShadowBotPlugin，实际是 ${exportName}`)
    pluginFactory = exportedFactory
    pluginHooks = await pluginFactory()
    const hookProblems = []
    if (typeof pluginHooks.config !== "function") hookProblems.push("缺 config 钩子")
    if (!pluginHooks.auth) hookProblems.push("缺 auth 钩子")
    if (pluginHooks.auth?.provider !== "shadowbot") hookProblems.push("auth.provider 必须是 shadowbot")
    if (typeof pluginHooks.auth?.loader !== "function") hookProblems.push("缺 auth.loader")
    if (!Array.isArray(pluginHooks.auth?.methods) || pluginHooks.auth.methods.length !== 2) {
      hookProblems.push("auth.methods 必须是浏览器登录、从本机导入两条")
    }
    if (Array.isArray(pluginHooks.auth?.methods) && pluginHooks.auth.methods.some((methodEntry) => methodEntry.type !== "oauth")) {
      hookProblems.push("auth.methods 必须全部是 oauth 类型")
    }
    if (typeof pluginHooks.auth?.usage !== "function") hookProblems.push("缺 auth.usage")
    if (!pluginHooks.auth?.icon?.startsWith("data:image/png;base64,")) {
      hookProblems.push("auth.icon 必须是官方 PNG 的 data URI")
    }
    if (typeof pluginHooks.auth?.import !== "function") hookProblems.push("缺 auth.import 多账号导入")
    if (pluginHooks.provider?.id !== "shadowbot") hookProblems.push("provider.id 必须是 shadowbot")
    if (typeof pluginHooks.provider?.models !== "function") hookProblems.push("缺 provider.models")
    if (packageManifest.magpie?.icon !== pluginHooks.auth?.icon) hookProblems.push("插件卡图标与 auth.icon 不一致")
    if (packageManifest.magpie?.maxConcurrency !== pluginHooks.auth?.maxConcurrency) {
      hookProblems.push("插件卡并发上限与 auth.maxConcurrency 不一致")
    }
    if (hookProblems.length) hookProblems.forEach(checkFailed)
    else checkPassed("插件钩子形状完整（config / auth / provider / import）")
  }
}

if (pluginHooks) {
  const providerConfig = {}
  await pluginHooks.config(providerConfig)
  const providerDeclaration = providerConfig.provider?.shadowbot
  if (!providerDeclaration) {
    checkFailed("config 没有注册 provider.shadowbot")
  } else {
    const declarationProblems = []
    if (providerDeclaration.name !== "影刀 ShadowBot") declarationProblems.push("provider 显示名必须是 影刀 ShadowBot")
    if (providerDeclaration.npm !== "@ai-sdk/openai-compatible") declarationProblems.push("provider npm 必须是 @ai-sdk/openai-compatible")
    if (providerDeclaration.api !== SHADOWBOT_BASE_URL) declarationProblems.push("provider.api 必须指向 ShadowBot 云端基址")
    const modelIds = Object.keys(providerDeclaration.models || {})
    if (modelIds.length !== 6) declarationProblems.push(`静态模型表应有 6 个模型，实际 ${modelIds.length} 个`)
    for (const [modelId, modelRecord] of Object.entries(providerDeclaration.models || {})) {
      const modelDef = MODEL_DEFS.find((candidateModel) => candidateModel.id === modelId)
      if (modelRecord.id !== modelId) declarationProblems.push(`模型 ${modelId} 的 id 不一致`)
      if (!modelRecord.name) declarationProblems.push(`模型 ${modelId} 缺 name`)
      if (modelRecord.api?.url !== SHADOWBOT_BASE_URL) declarationProblems.push(`模型 ${modelId} 没有指向云端基址`)
      if (!modelDef) {
        declarationProblems.push(`模型 ${modelId} 不在 MODEL_DEFS 中`)
        continue
      }
      if (modelRecord.limit?.context !== modelDef.context || modelRecord.limit?.output !== modelDef.output) {
        declarationProblems.push(`模型 ${modelId} 的规格与 MODEL_DEFS 不一致`)
      }
      if (modelRecord.capabilities?.toolcall !== modelDef.toolcall) {
        declarationProblems.push(`模型 ${modelId} 的工具能力与 MODEL_DEFS 不一致`)
      }
      if (modelRecord.capabilities?.reasoning !== (modelDef.reasoning.length > 0)) {
        declarationProblems.push(`模型 ${modelId} 的思考能力与 MODEL_DEFS 不一致`)
      }
    }
    if (declarationProblems.length) declarationProblems.forEach(checkFailed)
    else checkPassed("config 注册云端 provider 与 6 个模型")
  }

  {
    const [browserMethod, localMethod] = pluginHooks.auth.methods
    const loginProblems = []
    if (browserMethod?.type !== "oauth") loginProblems.push("浏览器登录必须是 oauth 类型")
    if (browserMethod?.label !== "浏览器登录") loginProblems.push("第一条应是浏览器登录")
    if (typeof browserMethod?.authorize !== "function") loginProblems.push("浏览器登录缺 authorize")
    if (localMethod?.type !== "oauth") loginProblems.push("从本机导入必须是 oauth 类型")
    if (localMethod?.label !== "从本机导入") loginProblems.push("第二条应是从本机导入")
    if (typeof localMethod?.authorize !== "function") loginProblems.push("从本机导入缺 authorize")
    if (pluginHooks.auth.methods.some((methodEntry) => methodEntry.type === "api")) {
      loginProblems.push("auth.methods 不能再用 api 类型")
    }
    if (pluginHooks.auth.methods.some((methodEntry) => String(methodEntry.label || "").includes(SHADOWBOT_TOKEN_ENV))) {
      loginProblems.push("环境变量不能作为登录方式")
    }
    if (loginProblems.length) loginProblems.forEach(checkFailed)
    else checkPassed("auth.methods 覆盖浏览器登录与从本机导入，全部是 oauth")
  }

  if (pluginFactory) {
    const oauthProbe = await pluginFactory({}, {
      fetchImpl: createCheckFetch(),
      browserLoginImpl: async () => ({ type: "success", access: "check-browser-token", key: "check-browser-token", expires: 0, accountId: "浏览器登录" }),
    })
    const oauthProblems = []
    const loginDescriptor = await oauthProbe.auth.methods[0].authorize()
    if (loginDescriptor?.url !== SHADOWBOT_CONSOLE_LOGIN_URL) oauthProblems.push("浏览器登录应打开 ShadowBot 客户端登录页")
    if (loginDescriptor?.method !== "auto" || loginDescriptor?.opened !== true) {
      oauthProblems.push("浏览器登录应声明 method=auto 且 opened=true")
    }
    if (typeof loginDescriptor?.close !== "function") oauthProblems.push("浏览器登录缺 close")
    if (typeof loginDescriptor?.callback !== "function") oauthProblems.push("浏览器登录缺 callback")
    const oauthCallbackResult = await loginDescriptor?.callback?.()
    if (oauthCallbackResult?.type !== "success" || oauthCallbackResult?.access !== "check-browser-token") {
      oauthProblems.push("浏览器登录 callback 必须把成功结果交回宿主")
    }
    if (oauthCallbackResult?.accountId !== "baijiu666") oauthProblems.push("浏览器登录成功后账号名必须是 baijiu666")
    if (oauthCallbackResult?.expires !== 0 || oauthCallbackResult?.access !== "check-browser-token") {
      oauthProblems.push("浏览器登录成功结果必须带 key 与 expires: 0")
    }
    if (oauthCallbackResult?.metadata?.plan !== "创业版") oauthProblems.push("浏览器登录成功结果必须带套餐名")
    if (oauthProblems.length) oauthProblems.forEach(checkFailed)
    else checkPassed("浏览器登录返回 oauth 描述，callback 交回带账号名的结构化结果")
  }

  if (pluginFactory) {
    const localProbe = await pluginFactory({}, {
      fetchImpl: createCheckFetch(),
      localImportOptions: { fetchImpl: null, levelDbDirectories: [], logDirectories: [] },
    })
    const localProblems = []
    const localFlow = await localProbe.auth.methods[1].authorize()
    if (localFlow?.opened !== true || typeof localFlow?.callback !== "function") {
      localProblems.push("从本机导入必须是 oauth 流程并带 callback")
    }
    const localFailure = (await localFlow?.callback?.()) || { type: "failed", error: "" }
    if (localFailure.type !== "failed") localProblems.push("没有本机登录态时必须返回 failed")
    if (!/本机 ShadowBot 登录态已过期|先启动并登录 ShadowBot/u.test(String(localFailure.error || ""))) {
      localProblems.push("本机导入失败必须提示登录态不可用")
    }
    if (!String(localFailure.error || "").includes("浏览器登录")) {
      localProblems.push("本机导入失败必须提示改用浏览器登录")
    }
    if (Object.hasOwn(localFailure, "key")) localProblems.push("失败结果不能带 token")

    const loggedInProbe = await pluginFactory({}, {
      fetchImpl: createCheckFetch(),
      localImportOptions: {
        fetchImpl: async () =>
          Response.json({ Data: { loggedIn: true, AccessToken: "check-import-token", DisplayName: "检查账号" } }),
        levelDbDirectories: [],
        logDirectories: [],
      },
    })
    const loggedInFlow = await loggedInProbe.auth.methods[1].authorize()
    const localSuccess = (await loggedInFlow?.callback?.()) || { type: "failed", error: "" }
    if (localSuccess.type !== "success" || localSuccess.access !== "check-import-token") {
      localProblems.push("桌面端已登录时必须返回结构化成功与 token")
    }
    if (localSuccess.accountId !== "baijiu666") localProblems.push("本机导入成功后的账号名必须来自账号资料接口")
    if (localSuccess.metadata?.source !== "desktop") localProblems.push("本机导入应保留凭据来源")

    const importResults = await loggedInProbe.auth.import("")
    if (!Array.isArray(importResults) || importResults.length !== 1) {
      localProblems.push("auth.import 必须导入本机账号")
    } else if (importResults[0].type !== "success" || !importResults[0].access) {
      localProblems.push("auth.import 导入本机账号时应返回带 token 的结构化成功")
    }
    const emptyImportResults = await localProbe.auth.import("")
    if (!Array.isArray(emptyImportResults) || emptyImportResults[0]?.type !== "failed") {
      localProblems.push("auth.import 没有凭据时必须返回 failed，而不是空成功")
    }
    if (emptyImportResults[0]?.error !== LOCAL_IMPORT_HINT) {
      localProblems.push("auth.import 没有凭据时应给出本机导入提示")
    }

    if (localProblems.length) localProblems.forEach(checkFailed)
    else checkPassed("本机导入与多账号 import 返回结构化结果，不伪造成功")
  }

  if (pluginFactory) {
    const accountInfoCalls = []
    const walletCalls = []
    const quotaCalls = []
    const usageProbe = await pluginFactory({}, { fetchImpl: createCheckFetch(accountInfoCalls, walletCalls, quotaCalls) })
    const usageProblems = []
    if (typeof usageProbe.auth.usage !== "function") usageProblems.push("auth 缺 usage")
    const usageResult = await usageProbe.auth.usage(async () => ({ access: "check-usage-token" }))
    if (usageResult.user !== "baijiu666") usageProblems.push("usage.user 必须是账号资料里的 name")
    if (usageResult.plan !== "创业版") usageProblems.push("usage.plan 必须把 Startup Edition 映射成 创业版")
    if (usageResult.until !== "2027-01-01 23:59:59") usageProblems.push("usage.until 必须是账号到期时间")
    if (!Array.isArray(usageResult.windows)) usageProblems.push("usage.windows 必须是数组")
    if (accountInfoCalls.length !== 1 || !String(accountInfoCalls[0].requestUrl).endsWith(SHADOWBOT_ACCOUNT_INFO_PATH)) {
      usageProblems.push("usage 必须调用账号资料接口 /api/v1/user/info/rich")
    }
    if (walletCalls.length !== 1 || !String(walletCalls[0].requestUrl).endsWith(SHADOWBOT_WALLET_PAGE_PATH)) {
      usageProblems.push("usage 必须调用积分接口 /api/v1/trade/wallet/page")
    } else {
      const walletBody = JSON.parse(walletCalls[0].requestInit.body)
      if (walletBody.page !== 1 || walletBody.size !== 50) usageProblems.push("积分接口请求体必须是 {page:1,size:50}")
    }
    if (quotaCalls.length !== 2 || quotaCalls.some((quotaCall) => !String(quotaCall.requestUrl).endsWith(SHADOWBOT_CHAT_QUOTA_PATH))) {
      usageProblems.push("usage 必须各调用一次 copilot 与 magic-block 的次数接口")
    } else {
      const quotaBodies = quotaCalls.map((quotaCall) => JSON.parse(quotaCall.requestInit.body))
      if (JSON.stringify(quotaBodies) !== JSON.stringify([{ roleCode: "copilot" }, { roleCode: "magic-block" }])) {
        usageProblems.push("次数接口请求体必须是 copilot 与 magic-block")
      }
    }
    const chatWindow = usageResult.windows?.find((windowEntry) => windowEntry.name === "AI对话次数")
    if (!chatWindow || chatWindow.amount !== 20 || chatWindow.limit !== 300 || chatWindow.display !== "剩余 280 次 · 12-31 17:55 刷新") {
      usageProblems.push("usage.windows 必须有正确的 AI 对话次数窗口")
    }
    const magicWindow = usageResult.windows?.find((windowEntry) => windowEntry.name === "影刀指令次数")
    if (!magicWindow || magicWindow.amount !== 60 || magicWindow.limit !== 100 || magicWindow.display !== "剩余 40 次 · 12-08 17:55 刷新") {
      usageProblems.push("usage.windows 必须有正确的影刀指令次数窗口")
    }
    const rpaWindow = usageResult.windows?.find((windowEntry) => windowEntry.name === "RPA积分")
    if (!rpaWindow || rpaWindow.amount !== 100 || rpaWindow.limit !== 100) {
      usageProblems.push("usage.windows 必须有 RPA 积分窗口，金额 100")
    }
    const serviceWindow = usageResult.windows?.find((windowEntry) => windowEntry.name === "增值服务积分")
    if (!serviceWindow) {
      usageProblems.push("usage.windows 必须有增值服务积分窗口")
    } else {
      if (serviceWindow.amount !== 100 || serviceWindow.limit !== 100) {
        usageProblems.push("增值服务积分窗口必须用 ai-power 池的总积分")
      }
      if (serviceWindow.unit !== "积分" || serviceWindow.display !== "100 积分") {
        usageProblems.push("增值服务积分窗口必须带单位与显示文本")
      }
    }
    const savedToken = process.env[SHADOWBOT_TOKEN_ENV]
    try {
      delete process.env[SHADOWBOT_TOKEN_ENV]
      const missingUsage = await usageProbe.auth.usage(async () => undefined)
      if (!missingUsage.error) usageProblems.push("没有 token 时 usage 必须返回 error")
    } finally {
      if (savedToken === undefined) delete process.env[SHADOWBOT_TOKEN_ENV]
      else process.env[SHADOWBOT_TOKEN_ENV] = savedToken
    }
    if (usageProblems.length) usageProblems.forEach(checkFailed)
    else checkPassed("auth.usage 从账号资料、积分与次数接口返回账号名、套餐、积分与 AI 对话次数")
  }

  {
    const savedToken = process.env[SHADOWBOT_TOKEN_ENV]
    try {
      delete process.env[SHADOWBOT_TOKEN_ENV]
      const loader = await pluginHooks.auth.loader(async () => undefined)
      const response = await loader.fetch("https://placeholder.invalid/v1/chat/completions", {
        method: "POST",
        body: JSON.stringify({ model: "deepseek-v4.1-flash", messages: [{ role: "user", content: "你好" }] }),
      })
      const responsePayload = await response.json()
      if (response.status !== 401 || responsePayload.error?.code !== "sign_in_required") {
        checkFailed("没有 token 时 loader 必须返回 401 sign_in_required")
      } else {
        checkPassed("没有 token 时 loader 返回 401 sign_in_required，不伪造回答")
      }
    } finally {
      if (savedToken === undefined) delete process.env[SHADOWBOT_TOKEN_ENV]
      else process.env[SHADOWBOT_TOKEN_ENV] = savedToken
    }
  }

  {
    const transportProblems = []
    if (SHADOWBOT_BASE_URL !== "https://api.winrobot360.com") transportProblems.push("云端基址必须是 https://api.winrobot360.com")
    if (SHADOWBOT_CHAT_COMPLETIONS_PATH !== "/api/rpa-ai/v1/chat/completions") {
      transportProblems.push("completions 路径必须是 /api/rpa-ai/v1/chat/completions")
    }
    if (SHADOWBOT_CHAT_RESPONSES_PATH !== "/api/rpa-ai/v1/chat/responses") {
      transportProblems.push("responses 路径必须是 /api/rpa-ai/v1/chat/responses")
    }
    if (SHADOWBOT_ROLE_CODE !== "copilot") transportProblems.push("roleCode 必须是 copilot")

    const modelPathExpectations = [
      ["deepseek-v4.1-flash", SHADOWBOT_CHAT_COMPLETIONS_PATH],
      ["glm-5.3-flash", SHADOWBOT_CHAT_COMPLETIONS_PATH],
      ["gpt-6-luna", SHADOWBOT_CHAT_RESPONSES_PATH],
      ["gpt-6.1-sol", SHADOWBOT_CHAT_RESPONSES_PATH],
      ["deepseek-v4.1-flash-1017", SHADOWBOT_NATIVE_CHAT_PATH],
      ["deepseek-v4.1-flash-1017-magic", SHADOWBOT_NATIVE_CHAT_PATH],
    ]
    for (const [modelId, expectedPath] of modelPathExpectations) {
      if (chatPathForModel(modelId) !== expectedPath) transportProblems.push(`模型 ${modelId} 的云端路径不正确`)
    }

    const transportSource = readRepositoryFile("src/transport.mjs")
    for (const forbiddenField of ["chatId", "sessionId", "appId", "isDisableProxy"]) {
      if (transportSource.includes(forbiddenField)) transportProblems.push(`transport 不应出现 ${forbiddenField}`)
    }

    if (transportProblems.length) transportProblems.forEach(checkFailed)
    else checkPassed("transport 指向 ShadowBot 云端 completions、responses 与 native 接口，六个模型路径正确")
  }

  if (pluginFactory) {
    const probeExpectations = [
      ["deepseek-v4.1-flash", SHADOWBOT_CHAT_COMPLETIONS_PATH],
      ["gpt-6-luna", SHADOWBOT_CHAT_RESPONSES_PATH],
      ["deepseek-v4.1-flash-1017", SHADOWBOT_NATIVE_CHAT_PATH],
      ["deepseek-v4.1-flash-1017-magic", SHADOWBOT_NATIVE_CHAT_PATH],
    ]
    const probeProblems = []
    for (const [modelId, expectedPath] of probeExpectations) {
      const probeRequests = []
      const probeHooks = await pluginFactory({}, {
        fetchImpl: async (requestUrl, requestInit) => {
          probeRequests.push({ requestUrl, requestInit })
          return Response.json(
            modelId.startsWith("gpt-")
              ? { model: modelId, output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: "ok" }] }] }
              : { model: modelId, choices: [{ message: { role: "assistant", content: "ok" }, finish_reason: "stop" }] },
          )
        },
      })
      const probeLoader = await probeHooks.auth.loader(async () => ({ access: "check-token" }))
      const probeResponse = await probeLoader.fetch("https://placeholder.invalid/v1/chat/completions", {
        method: "POST",
        body: JSON.stringify({ model: modelId, messages: [{ role: "user", content: "检查" }] }),
      })
      if (probeResponse.status !== 200) probeProblems.push(`模型 ${modelId} 的探针请求失败`)
      if (probeRequests.length !== 1) {
        probeProblems.push(`模型 ${modelId} 应只发一次云端请求`)
        continue
      }
      if (probeRequests[0].requestUrl !== `${SHADOWBOT_BASE_URL}${expectedPath}`) {
        probeProblems.push(`模型 ${modelId} 没有访问 ${expectedPath}`)
      }
      const probeBody = JSON.parse(probeRequests[0].requestInit.body)
      const expectedBodyKeys =
        modelId.startsWith("deepseek-v4.1-flash-1017") ? ["recordList", "roleCode", "user"] : ["messages", "model", "roleCode", "stream"]
      if (JSON.stringify(Object.keys(probeBody).sort()) !== JSON.stringify(expectedBodyKeys)) {
        probeProblems.push(`模型 ${modelId} 的请求体字段不正确`)
      }
      if (modelId.startsWith("deepseek-v4.1-flash-1017")) {
        const expectedRoleCode = modelId.endsWith("-magic") ? "magic-block" : "copilot"
        if (probeBody.roleCode !== expectedRoleCode || !Array.isArray(probeBody.recordList)) {
          probeProblems.push(`模型 ${modelId} 的 roleCode 或 recordList 不正确`)
        }
        if (!String(probeBody.user || "").includes("检查")) probeProblems.push(`模型 ${modelId} 没有把用户文本放进 user`)
      } else {
        if (probeBody.roleCode !== "copilot" || probeBody.stream !== false || probeBody.model !== modelId) {
          probeProblems.push(`模型 ${modelId} 的 roleCode、stream 或 model 不正确`)
        }
        if (!Array.isArray(probeBody.messages) || probeBody.messages.length !== 1) {
          probeProblems.push(`模型 ${modelId} 没有原样发送 OpenAI messages`)
        }
      }
    }
    if (probeProblems.length) probeProblems.forEach(checkFailed)
    else checkPassed("completions 与 responses 请求体都含 model、messages、roleCode，且 stream 固定为 false")
  }
}

{
  const scannedCodePaths = codeFilePaths.filter((scannedFilePath) => scannedFilePath !== "tools/check.mjs")
  const desktopApiFiles = new Set(["src/local-import.mjs", "tests/local-import.test.mjs"])
  const loopbackFiles = new Set([...desktopApiFiles, "src/browser-login.mjs", "tests/browser-login.test.mjs"])
  const localApiOffences = []
  for (const codeFilePath of scannedCodePaths) {
    const codeText = readRepositoryFile(codeFilePath)
    if (!desktopApiFiles.has(codeFilePath) && /42500|opencode/iu.test(codeText)) {
      localApiOffences.push(`${codeFilePath} 仍含本机 42500 或 opencode 痕迹`)
    }
    if (!loopbackFiles.has(codeFilePath) && /127\.0\.0\.1|localhost/iu.test(codeText)) {
      localApiOffences.push(`${codeFilePath} 依赖本机回环地址`)
    }
  }
  if (localApiOffences.length) localApiOffences.forEach(checkFailed)
  else checkPassed("42500 只在 src/local-import.mjs，聊天模块不依赖本机接口")
}

{
  const chatModulePaths = ["index.mjs", "src/account-info.mjs", "src/credential.mjs", "src/errors.mjs", "src/models.mjs", "src/transport.mjs"]
  const chatProblems = []
  for (const modulePath of chatModulePaths) {
    const codeText = readRepositoryFile(modulePath)
    for (const urlMatch of codeText.matchAll(/https?:\/\/[A-Za-z0-9.-]+/gu)) {
      if (!urlMatch[0].startsWith(SHADOWBOT_BASE_URL)) chatProblems.push(`${modulePath} 出现非云端地址 ${urlMatch[0]}`)
    }
    if (/42500|opencode|127\.0\.0\.1|localhost/iu.test(codeText)) chatProblems.push(`${modulePath} 出现本机接口痕迹`)
  }
  if (chatProblems.length) chatProblems.forEach(checkFailed)
  else checkPassed("聊天路径只访问 ShadowBot 云端基址")
}

{
  const consoleKeysPresent = ["ACCESS_TOKEN", "accessToken", "token"].every((storageKey) =>
    SHADOWBOT_TOKEN_STORAGE_KEYS.includes(storageKey),
  )
  if (SHADOWBOT_CONSOLE_LOGIN_URL !== "https://rpa-client.yingdao.com/login" || !consoleKeysPresent) {
    checkFailed("浏览器登录必须打开 rpa-client.yingdao.com 登录页并读取 ACCESS_TOKEN / accessToken / token")
  } else {
    checkPassed("浏览器登录指向客户端登录页，读取 localStorage 的 ACCESS_TOKEN / accessToken / token")
  }
}

{
  const browserLoginSource = readRepositoryFile("src/browser-login.mjs")
  const profileProblems = []
  if (!browserLoginSource.includes("--disable-blink-features=AutomationControlled")) {
    profileProblems.push("浏览器启动必须带 --disable-blink-features=AutomationControlled")
  }
  if (!browserLoginSource.includes("--no-proxy-server")) {
    profileProblems.push("浏览器登录必须直连，不继承可能失效的系统代理")
  }
  if (!browserLoginSource.includes("--no-first-run") || !browserLoginSource.includes("--no-default-browser-check")) {
    profileProblems.push("浏览器启动必须保留 --no-first-run 与 --no-default-browser-check")
  }
  if (browserLoginSource.includes("--enable-automation")) profileProblems.push("浏览器启动不能带 --enable-automation")
  if (!browserLoginSource.includes("mkdtempSync")) profileProblems.push("每次浏览器登录必须使用新建的临时 profile")
  if (!browserLoginSource.includes("rmSync")) profileProblems.push("浏览器登录结束必须删除临时 profile")
  if (browserLoginSource.includes("browserProfileDirectory")) profileProblems.push("不能复用固定 profile 目录")

  if (profileProblems.length) profileProblems.forEach(checkFailed)
  else checkPassed("浏览器登录使用临时 profile 并删除，启动参数规避 webdriver 识别")
}

{
  const commentOffences = []
  for (const codeFilePath of codeFilePaths) {
    for (const [lineIndex, sourceLine] of readRepositoryFile(codeFilePath).split("\n").entries()) {
      if (/^\s*(\/\/|\/\*|\*)/u.test(sourceLine)) {
        commentOffences.push(`${codeFilePath}:${lineIndex + 1} 有注释行`)
        continue
      }
      const strippedLine = sourceLine.replace(/[a-zA-Z][a-zA-Z0-9+.-]*:\/\/\S+/gu, "").replace(/\\\//gu, "")
      if (strippedLine.includes(LINE_COMMENT_MARK)) commentOffences.push(`${codeFilePath}:${lineIndex + 1} 行尾有行注释`)
      if (strippedLine.includes(BLOCK_COMMENT_OPEN) || strippedLine.includes(BLOCK_COMMENT_CLOSE)) {
        commentOffences.push(`${codeFilePath}:${lineIndex + 1} 有块注释标记`)
      }
    }
  }
  if (commentOffences.length) commentOffences.forEach(checkFailed)
  else checkPassed("代码里没有注释")
}

{
  const shortNamePatterns = [
    /\b(?:const|let|var|function|class)\s+([A-Za-z_$][A-Za-z0-9_$]?)\b/gu,
    /\bfunction\s*\(\s*([A-Za-z_$][A-Za-z0-9_$]?)\s*[,)]/gu,
    /\(\s*([A-Za-z_$][A-Za-z0-9_$]?)\s*\)\s*=>/gu,
    /\bcatch\s*\(\s*([A-Za-z_$][A-Za-z0-9_$]?)\s*\)/gu,
  ]
  const shortNameOffences = []
  for (const sourceFilePath of codeFilePaths) {
    for (const [lineIndex, sourceLine] of readRepositoryFile(sourceFilePath).split("\n").entries()) {
      for (const shortNamePattern of shortNamePatterns) {
        shortNamePattern.lastIndex = 0
        for (const nameMatch of sourceLine.matchAll(shortNamePattern)) {
          shortNameOffences.push(`${sourceFilePath}:${lineIndex + 1} 用了过短名称 ${nameMatch[1]}`)
        }
      }
    }
  }
  if (shortNameOffences.length) shortNameOffences.forEach(checkFailed)
  else checkPassed("变量与函数名都表明用途")
}

{
  const secretFilePaths = ["index.mjs", "README.md", "CHANGELOG.md", ...sourceModulePaths, ...testFilePaths]
  const secretPatterns = [
    [/eyJ[A-Za-z0-9_-]{20,}\./u, "疑似 JWT"],
    [/Bearer\s+[A-Za-z0-9._-]{24,}/u, "疑似真实 Bearer 令牌"],
    [/[A-Za-z]:[\\/](?:Users|AI|magpie)(?:[\\/]|$)/u, "本机绝对路径"],
  ]
  const secretOffences = []
  for (const secretFilePath of secretFilePaths) {
    const secretText = readRepositoryFile(secretFilePath)
    for (const [secretPattern, secretLabel] of secretPatterns) {
      if (secretPattern.test(secretText)) secretOffences.push(`${secretFilePath}: ${secretLabel}`)
    }
  }
  if (secretOffences.length) secretOffences.forEach(checkFailed)
  else checkPassed("没有真实凭据与本机绝对路径")
}

console.log(failureCount ? `\n${failureCount} 项未通过` : "\n全部通过")
process.exit(failureCount ? 1 : 0)
