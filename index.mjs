import crypto from "node:crypto"
import fileSystem from "node:fs"
import operatingSystem from "node:os"
import path from "node:path"

import { fetchAccountProfile, fetchWalletPoints } from "./src/account-info.mjs"
import {
  SHADOWBOT_CONSOLE_LOGIN_URL,
  browserLogin,
} from "./src/browser-login.mjs"
import { resolveShadowBotToken } from "./src/credential.mjs"
import { CODES, jsonError, notImplemented, signInRequired } from "./src/errors.mjs"
import { LOCAL_IMPORT_HINT, importLocalCredentials } from "./src/local-import.mjs"
import { MODEL_DEFS, PROVIDER, PROVIDER_NAME, PROVIDER_SDK, modelsForConfig, modelsForProvider } from "./src/models.mjs"
import {
  SHADOWBOT_BASE_URL,
  ShadowBotCloudError,
  createTransport,
} from "./src/transport.mjs"

const ICON =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEQAAABKCAYAAAACGfLCAAAACXBIWXMAAAsTAAALEwEAmpwYAAAE9GlUWHRYTUw6Y29tLmFkb2JlLnhtcAAAAAAAPD94cGFja2V0IGJlZ2luPSLvu78iIGlkPSJXNU0wTXBDZWhpSHpyZVN6TlRjemtjOWQiPz4gPHg6eG1wbWV0YSB4bWxuczp4PSJhZG9iZTpuczptZXRhLyIgeDp4bXB0az0iQWRvYmUgWE1QIENvcmUgNy4yLWMwMDAgNzkuMWI2NWE3OWI0LCAyMDIyLzA2LzEzLTIyOjAxOjAxICAgICAgICAiPiA8cmRmOlJERiB4bWxuczpyZGY9Imh0dHA6Ly93d3cudzMub3JnLzE5OTkvMDIvMjItcmRmLXN5bnRheC1ucyMiPiA8cmRmOkRlc2NyaXB0aW9uIHJkZjphYm91dD0iIiB4bWxuczp4bXA9Imh0dHA6Ly9ucy5hZG9iZS5jb20veGFwLzEuMC8iIHhtbG5zOmRjPSJodHRwOi8vcHVybC5vcmcvZGMvZWxlbWVudHMvMS4xLyIgeG1sbnM6cGhvdG9zaG9wPSJodHRwOi8vbnMuYWRvYmUuY29tL3Bob3Rvc2hvcC8xLjAvIiB4bWxuczp4bXBNTT0iaHR0cDovL25zLmFkb2JlLmNvbS94YXAvMS4wL21tLyIgeG1sbnM6c3RFdnQ9Imh0dHA6Ly9ucy5hZG9iZS5jb20veGFwLzEuMC9zVHlwZS9SZXNvdXJjZUV2ZW50IyIgeG1wOkNyZWF0b3JUb29sPSJBZG9iZSBQaG90b3Nob3AgMjMuNSAoTWFjaW50b3NoKSIgeG1wOkNyZWF0ZURhdGU9IjIwMjUtMDctMTFUMTk6MTQ6NTYrMDg6MDAiIHhtcDpNb2RpZnlEYXRlPSIyMDI2LTAxLTEzVDIwOjIzOjE2KzA4OjAwIiB4bXA6TWV0YWRhdGFEYXRlPSIyMDI2LTAxLTEzVDIwOjIzOjE2KzA4OjAwIiBkYzpmb3JtYXQ9ImltYWdlL3BuZyIgcGhvdG9zaG9wOkNvbG9yTW9kZT0iMyIgeG1wTU06SW5zdGFuY2VJRD0ieG1wLmlpZDpjMzVkMGU5Yy1jYjE5LTQxYjMtOGE2Yi05NGE1OTkxY2I0MmIiIHhtcE1NOkRvY3VtZW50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"

const DEFAULT_MODEL_ID = "deepseek-v4.1-flash"
const MAX_CONCURRENCY = 5
const BROWSER_VERIFICATION_INPUT = "只回复OK"

function requestPathname(requestInput) {
  const requestUrl =
    typeof requestInput === "string"
      ? requestInput
      : requestInput instanceof URL
        ? requestInput.toString()
        : String(requestInput?.url || "")
  if (!requestUrl) return ""
  try {
    return new URL(requestUrl).pathname
  } catch {
    return requestUrl.split(/[?#]/u)[0] || ""
  }
}

function modelList() {
  const catalog = modelsForProvider()
  return {
    object: "list",
    data: Object.values(catalog).map((modelRecord) => ({
      id: modelRecord.id,
      object: "model",
      owned_by: PROVIDER_NAME,
    })),
  }
}

function openAIUsage(usage) {
  return {
    prompt_tokens: Number(usage?.prompt_tokens) || 0,
    completion_tokens: Number(usage?.completion_tokens) || 0,
    total_tokens: Number(usage?.total_tokens) || 0,
  }
}

function completionPayload(modelId, completion) {
  const message = { role: "assistant", content: completion.content }
  if (completion.reasoning) message.reasoning_content = completion.reasoning
  return {
    id: `chatcmpl-${crypto.randomUUID()}`,
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model: completion.model || modelId,
    choices: [
      {
        index: 0,
        message,
        finish_reason: completion.finishReason || "stop",
      },
    ],
    usage: openAIUsage(completion.usage),
  }
}

function streamPayload(modelId, completion) {
  const messageId = `chatcmpl-${crypto.randomUUID()}`
  const created = Math.floor(Date.now() / 1000)
  const delta = { role: "assistant", content: completion.content }
  if (completion.reasoning) delta.reasoning_content = completion.reasoning
  const firstChunk = {
    id: messageId,
    object: "chat.completion.chunk",
    created,
    model: completion.model || modelId,
    choices: [{ index: 0, delta, finish_reason: null }],
  }
  const finalChunk = {
    id: messageId,
    object: "chat.completion.chunk",
    created,
    model: completion.model || modelId,
    choices: [{ index: 0, delta: {}, finish_reason: completion.finishReason || "stop" }],
    usage: openAIUsage(completion.usage),
  }
  return `data: ${JSON.stringify(firstChunk)}\n\ndata: ${JSON.stringify(finalChunk)}\n\ndata: [DONE]\n\n`
}

function errorResponse(error) {
  if (error instanceof ShadowBotCloudError) {
    if (error.status === 401) return signInRequired(error.message)
    if (error.status === 400) return jsonError(400, error.message, CODES.invalidRequest)
    return jsonError(502, error.message, CODES.upstreamError)
  }
  return jsonError(502, String(error?.message || error), CODES.upstreamError)
}

async function tokenFromAuth(getAuth) {
  let auth
  try {
    auth = await getAuth()
  } catch {
    auth = undefined
  }
  return resolveShadowBotToken(auth)
}

const CHAT_QUOTA_TTL_MS = 12 * 60 * 60 * 1000
const CHAT_QUOTA_CACHE_LIMIT = 64
const CHAT_QUOTA_CACHE_FILE_ENV = "MAGPIE_SHADOWBOT_QUOTA_CACHE"
let chatQuotaCache = null

function chatQuotaCacheFile() {
  return process.env[CHAT_QUOTA_CACHE_FILE_ENV] || path.join(operatingSystem.homedir(), ".cache", "magpie", "shadowbot-chat-quota.json")
}

function chatQuotaKeyOf(token) {
  return crypto.createHash("sha256").update(String(token || "")).digest("hex")
}

function accountChatQuotaKeyOf(accountId) {
  const normalizedAccountId = String(accountId || "").trim()
  return normalizedAccountId ? `account:${normalizedAccountId}` : ""
}

function loadChatQuotaCache() {
  if (chatQuotaCache) return chatQuotaCache
  chatQuotaCache = new Map()
  try {
    const payload = JSON.parse(fileSystem.readFileSync(chatQuotaCacheFile(), "utf8"))
    for (const [cacheKey, cacheValue] of Object.entries(payload?.entries || {})) {
      if (cacheValue && Number.isFinite(cacheValue.recordedAt)) chatQuotaCache.set(cacheKey, cacheValue)
    }
  } catch {}
  return chatQuotaCache
}

function persistChatQuotaCache() {
  try {
    const filePath = chatQuotaCacheFile()
    fileSystem.mkdirSync(path.dirname(filePath), { recursive: true })
    const temporaryPath = `${filePath}.${process.pid}.tmp`
    fileSystem.writeFileSync(temporaryPath, JSON.stringify({ entries: Object.fromEntries(loadChatQuotaCache()) }))
    fileSystem.renameSync(temporaryPath, filePath)
  } catch {}
}

function recordChatQuota(token, completion, accountId = "") {
  const quota = completion?.quota
  if (!quota || quota.limit <= 0) return
  const cache = loadChatQuotaCache()
  const cacheKeys = [chatQuotaKeyOf(token), accountChatQuotaKeyOf(accountId)].filter(Boolean)
  for (const cacheKey of cacheKeys) {
    cache.delete(cacheKey)
    cache.set(cacheKey, { ...quota, recordedAt: Date.now() })
  }
  while (cache.size > CHAT_QUOTA_CACHE_LIMIT) {
    cache.delete(cache.keys().next().value)
  }
  persistChatQuotaCache()
}

function cachedChatQuota(token, accountId = "") {
  const cache = loadChatQuotaCache()
  const cacheKeys = [accountChatQuotaKeyOf(accountId), chatQuotaKeyOf(token)].filter(Boolean)
  for (const cacheKey of cacheKeys) {
    const cached = cache.get(cacheKey)
    if (!cached) continue
    if (Date.now() - cached.recordedAt > CHAT_QUOTA_TTL_MS) {
      cache.delete(cacheKey)
      persistChatQuotaCache()
      continue
    }
    return cached
  }
  return null
}

function refreshLabelOf(refreshAt) {
  const match = /^\d{4}-(\d{2}-\d{2})[ T](\d{2}:\d{2})/u.exec(String(refreshAt || ""))
  return match ? `${match[1]} ${match[2]}` : ""
}

export const ShadowBotPlugin = async (_ctx = {}, options = {}) => {
  const fetchImpl = typeof options.fetchImpl === "function" ? options.fetchImpl : fetch
  const browserLoginImpl = typeof options.browserLoginImpl === "function" ? options.browserLoginImpl : browserLogin
  const localImportImpl = typeof options.localImportImpl === "function" ? options.localImportImpl : importLocalCredentials
  const browserLoginOptions = options.browserLoginOptions || {}
  const localImportOptions = options.localImportOptions || {}
  const consoleLoginUrl = browserLoginOptions.url || SHADOWBOT_CONSOLE_LOGIN_URL
  const probeChatQuota = options.chatQuotaProbe !== false

  async function verifyCloudToken(token, signal) {
    const verificationTransport = createTransport({ baseURL: SHADOWBOT_BASE_URL, fetchImpl })
    try {
      const completion = await verificationTransport.chat({ model: DEFAULT_MODEL_ID, input: BROWSER_VERIFICATION_INPUT, token, signal })
      recordChatQuota(token, completion)
      return { ok: true }
    } catch (error) {
      if (error instanceof ShadowBotCloudError && error.status === 401) {
        return { ok: false, message: "这个 token 无效或已过期，请在登录页重新登录后再试" }
      }
      if (error instanceof ShadowBotCloudError && error.code === CODES.upstreamUnavailable) {
        return { ok: false, message: `连不上 ShadowBot 云端，无法校验 token：${error.message}` }
      }
      return { ok: false, message: String(error?.message || error) }
    }
  }

  async function accountProfileOf(token, signal) {
    return fetchAccountProfile(token, { fetchImpl, signal })
  }

  function loginSuccess({ token, profile, fallbackAccountId, metadata }) {
    return {
      type: "success",
      access: token,
      expires: 0,
      accountId: profile.accountId || fallbackAccountId,
      metadata: {
        ...metadata,
        plan: profile.plan,
        expiresAt: profile.expiresAt,
        remainDays: profile.remainDays,
      },
    }
  }

  function startBrowserLogin(signal) {
    const loginPromise = Promise.resolve()
      .then(() => browserLoginImpl({ ...browserLoginOptions, signal, verifyToken: verifyCloudToken }))
      .catch((error) => ({ type: "failed", error: String(error?.message || error) }))
    loginPromise.catch(() => {})
    return loginPromise
  }

  async function authorizeBrowserLogin() {
    const loginController = new AbortController()
    const loginPromise = startBrowserLogin(loginController.signal)
    return {
      url: consoleLoginUrl,
      method: "auto",
      opened: true,
      instructions:
        "已打开 ShadowBot 控制台登录页：在窗口里手动登录，插件会自动读取 token 并用云端接口校验一次，不需要复制任何内容。",
      close: () => loginController.abort(),
      async callback(_value, callbackOptions = {}) {
        const callbackSignal = callbackOptions?.signal
        const abortOnSignal = () => loginController.abort()
        if (callbackSignal?.aborted) loginController.abort()
        else callbackSignal?.addEventListener?.("abort", abortOnSignal, { once: true })
        try {
          const loginResult = await loginPromise
          if (loginResult?.type !== "success") return loginResult
          const token = String(loginResult.access || loginResult.key || "")
          const profile = await accountProfileOf(token, callbackSignal)
          return loginSuccess({ token, profile, fallbackAccountId: "ShadowBot", metadata: { source: "browser" } })
        } finally {
          callbackSignal?.removeEventListener?.("abort", abortOnSignal)
          loginController.abort()
        }
      },
    }
  }

  async function authorizeLocalImport() {
    return {
      url: "",
      method: "auto",
      opened: true,
      instructions: "正在读取本机 ShadowBot 登录态…",
      async callback(_value, callbackOptions = {}) {
        const callbackSignal = callbackOptions?.signal
        let imported
        try {
          imported = await localImportImpl({ fetchImpl, ...localImportOptions, signal: callbackSignal })
        } catch (error) {
          return { type: "failed", error: String(error?.message || error) }
        }
        const credentials = Array.isArray(imported?.credentials) ? imported.credentials : []
        const validCredentials = []
        for (const credential of credentials) {
          const profile = await accountProfileOf(credential.token, callbackSignal)
          if (profile.accountId) validCredentials.push({ credential, profile })
        }
        if (!validCredentials.length) {
          return { type: "failed", error: "本机 ShadowBot 登录态已过期，请改用「浏览器登录」" }
        }
        const [current] = validCredentials
        const accounts = validCredentials.map(({ credential, profile }) => ({
          key: credential.token,
          accountId: profile.accountId || credential.label,
        }))
        return {
          ...loginSuccess({
            token: current.credential.token,
            profile: current.profile,
            fallbackAccountId: current.credential.label,
            metadata: { source: current.credential.source },
          }),
          accounts,
        }
      },
    }
  }

  async function importAccounts(_texts, { signal } = {}) {
    const results = []
    const importedTokens = new Set()
    let localResult = null
    if (!signal?.aborted) {
      try {
        localResult = await localImportImpl({ fetchImpl, ...localImportOptions, signal })
      } catch {
        localResult = null
      }
    }
    for (const credential of Array.isArray(localResult?.credentials) ? localResult.credentials : []) {
      if (importedTokens.has(credential.token)) continue
      const profile = await accountProfileOf(credential.token, signal)
      if (!profile.accountId) continue
      importedTokens.add(credential.token)
      results.push(
        loginSuccess({
          token: credential.token,
          profile,
          fallbackAccountId: credential.label,
          metadata: { source: credential.source },
        }),
      )
    }

    if (results.length > 0) return results
    if (signal?.aborted) return [{ type: "failed", error: "已取消" }]
    return [{ type: "failed", error: localResult?.error || LOCAL_IMPORT_HINT }]
  }

  return {
    async config(providerConfig) {
      providerConfig.provider ??= {}
      providerConfig.provider[PROVIDER] ??= {
        name: PROVIDER_NAME,
        npm: PROVIDER_SDK,
        api: SHADOWBOT_BASE_URL,
        models: modelsForConfig(),
      }
    },

    auth: {
      provider: PROVIDER,
      icon: ICON,
      maxConcurrency: MAX_CONCURRENCY,

      methods: [
        {
          type: "oauth",
          label: "浏览器登录",
          authorize: authorizeBrowserLogin,
        },
        {
          type: "oauth",
          label: "从本机导入",
          authorize: authorizeLocalImport,
        },
      ],

      import: importAccounts,

      async usage(getAuth, _provider, usageOptions = {}) {
        const tokenState = await tokenFromAuth(getAuth)
        if (!tokenState.ok) return { error: tokenState.error.message, signIn: "kept", windows: [] }
        const usageSignal = usageOptions?.signal
        const [profile, walletPoints] = await Promise.all([
          accountProfileOf(tokenState.token, usageSignal),
          fetchWalletPoints(tokenState.token, { fetchImpl, signal: usageSignal }),
        ])
        let chatQuota = cachedChatQuota(tokenState.token, probeChatQuota ? profile.accountId : "")
        if (!chatQuota && probeChatQuota) {
          try {
            const completion = await createTransport({ baseURL: SHADOWBOT_BASE_URL, fetchImpl }).chat({
              model: DEFAULT_MODEL_ID,
              input: BROWSER_VERIFICATION_INPUT,
              token: tokenState.token,
              signal: usageSignal,
            })
            recordChatQuota(tokenState.token, completion, profile.accountId)
            chatQuota = cachedChatQuota(tokenState.token, profile.accountId)
          } catch {}
        }
        const usageWindows = Array.isArray(walletPoints)
          ? walletPoints.map((walletRecord) => ({
              name: walletRecord.name,
              used: 0,
              amount: walletRecord.points,
              limit: walletRecord.points,
              unit: "积分",
              display: `${walletRecord.points} 积分`,
            }))
          : []
        if (chatQuota) {
          const usedPercent =
            chatQuota.limit > 0 ? Math.round((chatQuota.used / chatQuota.limit) * 10000) / 100 : 0
          const refreshLabel = refreshLabelOf(chatQuota.refreshAt)
          usageWindows.push({
            name: "AI对话次数",
            used: usedPercent,
            amount: chatQuota.used,
            limit: chatQuota.limit,
            unit: "次",
            display: refreshLabel ? `剩余 ${chatQuota.available} 次 · ${refreshLabel} 刷新` : `剩余 ${chatQuota.available} 次`,
          })
        }
        if (!profile.accountId) return { error: "读不到 ShadowBot 账号资料", signIn: "kept", windows: usageWindows }
        return {
          plan: profile.plan,
          user: profile.name || profile.accountId,
          until: profile.expiresAt,
          renew: "off",
          signIn: "kept",
          windows: usageWindows,
        }
      },

      async loader(getAuth) {
        const transport = createTransport({ baseURL: SHADOWBOT_BASE_URL, fetchImpl })
        return {
          baseURL: SHADOWBOT_BASE_URL,
          apiKey: "",
          async fetch(requestInput, init = {}) {
            const pathname = requestPathname(requestInput)
            if (/\/models$/u.test(pathname)) return Response.json(modelList())
            if (!/\/chat\/completions$/u.test(pathname)) {
              return notImplemented(`暂不支持 ${pathname || "该接口"}：本插件提供 /chat/completions 与 /models`)
            }

            let bodyText = init?.body
            if (bodyText == null && requestInput instanceof Request) bodyText = await requestInput.text()
            if (bodyText instanceof Uint8Array) bodyText = new TextDecoder().decode(bodyText)
            let parsedBody = null
            try {
              parsedBody = typeof bodyText === "string" && bodyText.trim() ? JSON.parse(bodyText) : {}
            } catch {
              return jsonError(400, "请求体不是合法 JSON", CODES.invalidRequest)
            }

            const modelId = String(parsedBody.model || DEFAULT_MODEL_ID)
            if (!MODEL_DEFS.some((modelDef) => modelDef.id === modelId)) {
              return jsonError(404, `ShadowBot 不支持模型：${modelId}`, CODES.modelNotFound, "model_not_found")
            }

            const tokenState = await tokenFromAuth(getAuth)
            if (!tokenState.ok) return signInRequired(tokenState.error.message)

            try {
              const completion = await transport.chat({
                model: modelId,
                messages: parsedBody.messages,
                input: parsedBody.input,
                token: tokenState.token,
                signal: init?.signal,
              })
              recordChatQuota(tokenState.token, completion)
              if (parsedBody.stream !== true) return Response.json(completionPayload(modelId, completion))
              return new Response(streamPayload(modelId, completion), {
                headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache" },
              })
            } catch (error) {
              return errorResponse(error)
            }
          },
        }
      },
    },

    provider: {
      id: PROVIDER,

      async models() {
        return modelsForProvider()
      },
    },
  }
}
