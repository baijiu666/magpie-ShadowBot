import crypto from "node:crypto"

import {
  SHADOWBOT_CONSOLE_LOGIN_URL,
  browserLogin,
} from "./src/browser-login.mjs"
import {
  SHADOWBOT_TOKEN_ENV,
  SIGN_IN_MESSAGE,
  resolveShadowBotToken,
  tokensFromText,
} from "./src/credential.mjs"
import { CODES, jsonError, notImplemented, signInRequired } from "./src/errors.mjs"
import { LOCAL_IMPORT_HINT, importLocalCredentials } from "./src/local-import.mjs"
import { MODEL_DEFS, PROVIDER, PROVIDER_NAME, PROVIDER_SDK, modelsForConfig, modelsForProvider } from "./src/models.mjs"
import {
  SHADOWBOT_BASE_URL,
  ShadowBotCloudError,
  createTransport,
} from "./src/transport.mjs"

const ICON =
  "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA2NCA2NCIgd2lkdGg9IjY0IiBoZWlnaHQ9IjY0Ij48ZGVmcz48bGluZWFyR3JhZGllbnQgaWQ9ImciIHgxPSIwIiB5MT0iMCIgeDI9IjEiIHkyPSIxIj48c3RvcCBvZmZzZXQ9IjAiIHN0b3AtY29sb3I9IiMxZjI5MzciLz48c3RvcCBvZmZzZXQ9IjEiIHN0b3AtY29sb3I9IiM0ZjQ2ZTUiLz48L2xpbmVhckdyYWRpZW50PjwvZGVmcz48cmVjdCB3aWR0aD0iNjQiIGhlaWdodD0iNjQiIHJ4PSIxNCIgZmlsbD0idXJsKCNnKSIvPjxwYXRoIGQ9Ik0zMiAxMnY4IiBzdHJva2U9IiNmZmYiIHN0cm9rZS13aWR0aD0iMyIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIi8+PGNpcmNsZSBjeD0iMzIiIGN5PSIxMSIgcj0iMy41IiBmaWxsPSIjZmZmIi8+PHJlY3QgeD0iMTUiIHk9IjIyIiB3aWR0aD0iMzQiIGhlaWdodD0iMjYiIHJ4PSI5IiBmaWxsPSIjZmZmIiBmaWxsLW9wYWNpdHk9IjAuOTQiLz48Y2lyY2xlIGN4PSIyNSIgY3k9IjM0IiByPSIzLjIiIGZpbGw9IiMzMTJlODEiLz48Y2lyY2xlIGN4PSIzOSIgY3k9IjM0IiByPSIzLjIiIGZpbGw9IiMzMTJlODEiLz48cGF0aCBkPSJNMjYgNDFoMTIiIHN0cm9rZT0iIzMxMmU4MSIgc3Ryb2tlLXdpZHRoPSIyLjYiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIvPjwvc3ZnPg=="

const DEFAULT_MODEL_ID = "deepseek-v4.1-flash"
const MAX_CONCURRENCY = 1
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

export const ShadowBotPlugin = async (_ctx = {}, options = {}) => {
  const fetchImpl = typeof options.fetchImpl === "function" ? options.fetchImpl : fetch
  const browserLoginImpl = typeof options.browserLoginImpl === "function" ? options.browserLoginImpl : browserLogin
  const localImportImpl = typeof options.localImportImpl === "function" ? options.localImportImpl : importLocalCredentials
  const browserLoginOptions = options.browserLoginOptions || {}
  const localImportOptions = options.localImportOptions || {}
  const consoleLoginUrl = browserLoginOptions.url || SHADOWBOT_CONSOLE_LOGIN_URL

  async function verifyCloudToken(token) {
    const verificationTransport = createTransport({ baseURL: SHADOWBOT_BASE_URL, fetchImpl })
    try {
      await verificationTransport.chat({ model: DEFAULT_MODEL_ID, input: BROWSER_VERIFICATION_INPUT, token })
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
          return await loginPromise
        } finally {
          callbackSignal?.removeEventListener?.("abort", abortOnSignal)
          loginController.abort()
        }
      },
    }
  }

  async function authorizeLocalImport() {
    let imported
    try {
      imported = await localImportImpl({ fetchImpl, ...localImportOptions })
    } catch (error) {
      return { type: "failed", error: String(error?.message || error) }
    }
    const [currentCredential] = Array.isArray(imported?.credentials) ? imported.credentials : []
    if (!currentCredential) return { type: "failed", error: imported?.error || LOCAL_IMPORT_HINT }
    return {
      type: "success",
      key: currentCredential.token,
      access: currentCredential.token,
      expires: 0,
      accountId: currentCredential.label,
      metadata: { source: currentCredential.source },
      accounts: imported.credentials.map((credential) => ({ key: credential.token, accountId: credential.label })),
    }
  }

  async function importAccounts(texts, { signal } = {}) {
    const results = []
    const importedTokens = new Set()
    const pastedTokens = tokensFromText(texts)
    for (const [tokenIndex, token] of pastedTokens.entries()) {
      importedTokens.add(token)
      results.push({
        type: "success",
        key: token,
        access: token,
        expires: 0,
        accountId: `粘贴 token ${tokenIndex + 1}`,
        metadata: { source: "paste" },
      })
    }

    let localResult = null
    if (!signal?.aborted) {
      try {
        localResult = await localImportImpl({ fetchImpl, ...localImportOptions })
      } catch {
        localResult = null
      }
    }
    for (const credential of Array.isArray(localResult?.credentials) ? localResult.credentials : []) {
      if (importedTokens.has(credential.token)) continue
      importedTokens.add(credential.token)
      results.push({
        type: "success",
        key: credential.token,
        access: credential.token,
        expires: 0,
        accountId: credential.label,
        metadata: { source: credential.source },
      })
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
          type: "api",
          keyless: true,
          label: "从本机导入",
          authorize: authorizeLocalImport,
        },
        {
          type: "api",
          label: "粘贴平台 token",
          placeholder: "ShadowBot 平台 token（Authorization 里 Bearer 之后的部分）",
        },
        {
          type: "api",
          keyless: true,
          label: `读取环境变量 ${SHADOWBOT_TOKEN_ENV}`,
          async authorize() {
            const tokenState = resolveShadowBotToken(undefined)
            if (!tokenState.ok) return { type: "failed", error: tokenState.error.message }
            return {
              type: "success",
              key: tokenState.token,
              access: tokenState.token,
              expires: 0,
              accountId: SHADOWBOT_TOKEN_ENV,
            }
          },
        },
      ],

      import: importAccounts,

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
