import { SIGN_IN_MESSAGE } from "./credential.mjs"
import { CODES } from "./errors.mjs"

export const SHADOWBOT_BASE_URL = "https://api.winrobot360.com"
export const SHADOWBOT_CHAT_COMPLETIONS_PATH = "/api/rpa-ai/v1/chat/completions"
export const SHADOWBOT_CHAT_RESPONSES_PATH = "/api/rpa-ai/v1/chat/responses"
export const SHADOWBOT_NATIVE_CHAT_PATH = "/api/v1/ai/chat"
export const SHADOWBOT_NATIVE_MODEL_ID = "deepseek-v4.1-flash-1017"
export const SHADOWBOT_ROLE_CODE = "copilot"

export class ShadowBotCloudError extends Error {
  constructor(message, { status = 0, code = CODES.upstreamError, body = "" } = {}) {
    super(message)
    this.name = "ShadowBotCloudError"
    this.status = status
    this.code = code
    this.body = body
  }
}

export function chatPathForModel(modelId) {
  if (modelId === SHADOWBOT_NATIVE_MODEL_ID) return SHADOWBOT_NATIVE_CHAT_PATH
  return String(modelId || "").startsWith("gpt-") ? SHADOWBOT_CHAT_RESPONSES_PATH : SHADOWBOT_CHAT_COMPLETIONS_PATH
}

function absoluteUrl(baseURL, apiPath) {
  const pathText = String(apiPath || "")
  if (/^https?:\/\//iu.test(pathText)) return pathText
  return `${baseURL}/${pathText.replace(/^\/+/u, "")}`
}

function messageOf(payload, fallback) {
  const candidates = [payload?.msg, payload?.error?.message, payload?.message, payload?.Message]
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim()) return candidate.trim()
  }
  return fallback
}

function nestedPayloadOf(payload) {
  return payload?.data && typeof payload.data === "object" ? payload.data : {}
}

function textOfContent(content) {
  if (typeof content === "string") return content
  if (!Array.isArray(content)) return ""
  return content
    .map((contentPart) => (contentPart && typeof contentPart === "object" && contentPart.type === "text" ? String(contentPart.text || "") : ""))
    .join("")
}

function usageOf(usage) {
  const promptTokens = Number(usage?.prompt_tokens ?? usage?.input_tokens ?? 0) || 0
  const completionTokens = Number(usage?.completion_tokens ?? usage?.output_tokens ?? 0) || 0
  const totalTokens = Number(usage?.total_tokens ?? usage?.total ?? 0) || promptTokens + completionTokens
  return {
    prompt_tokens: promptTokens,
    completion_tokens: completionTokens,
    total_tokens: totalTokens,
  }
}

function assertPayloadSucceeded(payload, bodyText) {
  const nestedPayload = nestedPayloadOf(payload)
  const payloadCode = payload?.code ?? nestedPayload.code
  const payloadSuccess = payload?.success ?? nestedPayload.success
  const payloadFailed = payloadSuccess === false || (payloadCode !== undefined && Number(payloadCode) !== 200)
  if (!payloadFailed) return

  const defaultMessage = payloadCode !== undefined ? `ShadowBot 云端返回失败（code ${payloadCode}）` : "ShadowBot 云端返回失败"
  const failureMessage = messageOf(payload, "") || messageOf(nestedPayload, "") || defaultMessage
  throw new ShadowBotCloudError(failureMessage, {
    status: 502,
    code: CODES.upstreamError,
    body: String(bodyText).slice(0, 2000),
  })
}

function responsesContentOf(outputItems) {
  const textParts = []
  let foundMessage = false
  for (const outputItem of outputItems) {
    if (!outputItem || typeof outputItem !== "object") continue
    if (outputItem.type !== "message" && outputItem.role !== "assistant") continue
    foundMessage = true
    if (!Array.isArray(outputItem.content)) continue
    for (const contentPart of outputItem.content) {
      if (!contentPart || typeof contentPart !== "object") continue
      if (contentPart.type === "output_text" && typeof contentPart.text === "string") textParts.push(contentPart.text)
    }
  }
  return foundMessage ? textParts.join("") : null
}

export function parseChatCompletion(payload, bodyText = "") {
  assertPayloadSucceeded(payload, bodyText)

  const nestedPayload = nestedPayloadOf(payload)
  const choices = Array.isArray(payload?.choices)
    ? payload.choices
    : Array.isArray(nestedPayload.choices)
      ? nestedPayload.choices
      : null
  const outputItems = Array.isArray(payload?.output)
    ? payload.output
    : Array.isArray(nestedPayload.output)
      ? nestedPayload.output
      : null
  const model = String(payload?.model ?? nestedPayload.model ?? "")
  const usage = usageOf(payload?.usage ?? nestedPayload.usage)
  const quota = {
    used: Number(payload?.usedChatTimes ?? nestedPayload.usedChatTimes) || 0,
    limit: Number(payload?.chatLimitTimes ?? nestedPayload.chatLimitTimes) || 0,
    available: Number(payload?.availableChatTimes ?? nestedPayload.availableChatTimes) || 0,
    refreshAt: String(payload?.weeklyQuotaRefreshTime ?? nestedPayload.weeklyQuotaRefreshTime ?? ""),
  }

  if (choices && choices.length > 0) {
    const choice = choices[0] || {}
    const message = choice.message && typeof choice.message === "object" ? choice.message : {}
    return {
      content: textOfContent(message.content),
      reasoning: typeof message.reasoning_content === "string" ? message.reasoning_content : "",
      finishReason: typeof choice.finish_reason === "string" ? choice.finish_reason : "",
      usage,
      quota,
      model,
    }
  }

  if (outputItems) {
    const content = responsesContentOf(outputItems)
    if (content !== null) {
      const responseStatus = String(payload?.status ?? nestedPayload.status ?? "")
      return {
        content,
        reasoning: "",
        finishReason: responseStatus === "incomplete" ? "length" : "stop",
        usage,
        quota,
        model,
      }
    }
  }

  throw new ShadowBotCloudError("ShadowBot 云端响应缺少 choices 或 output", {
    status: 502,
    code: CODES.upstreamError,
    body: String(bodyText).slice(0, 2000),
  })
}

function messagesOf(messages, input) {
  if (Array.isArray(messages) && messages.length > 0) return messages
  const inputText = String(input ?? "")
  if (inputText.trim()) return [{ role: "user", content: inputText }]
  return null
}

function nativeUserTextOf(messages) {
  return messages
    .map((messageRecord) => {
      const role = String(messageRecord?.role || "")
      const text = textOfContent(messageRecord?.content)
      if (!text) return ""
      if (role === "system") return `[系统]\n${text}`
      if (role === "assistant") return `助手：${text}`
      if (role === "tool" || role === "function") return `【工具结果】\n${text}`
      return `用户：${text}`
    })
    .filter(Boolean)
    .join("\n\n")
}

export function createTransport({ baseURL = SHADOWBOT_BASE_URL, fetchImpl = fetch, token = "", defaultHeaders = {}, signal } = {}) {
  if (!baseURL) throw new Error("createTransport 需要 baseURL")
  if (typeof fetchImpl !== "function") throw new Error("createTransport 需要 fetchImpl")

  const normalizedBaseURL = String(baseURL).replace(/\/+$/u, "")

  async function request(apiPath, { method = "GET", body, headers = {}, token: requestToken = token, signal: requestSignal = signal } = {}) {
    if (!String(apiPath || "").trim()) throw new Error("request 需要 path")

    const requestHeaders = new Headers({ accept: "application/json", ...defaultHeaders, ...headers })
    const bearerToken = String(requestToken || "").trim()
    if (bearerToken) requestHeaders.set("authorization", `Bearer ${bearerToken}`)

    let requestBody
    if (body !== undefined) {
      requestBody = typeof body === "string" ? body : JSON.stringify(body)
      if (!requestHeaders.has("content-type")) requestHeaders.set("content-type", "application/json")
    }

    let response
    try {
      response = await fetchImpl(absoluteUrl(normalizedBaseURL, apiPath), {
        method,
        headers: requestHeaders,
        body: requestBody,
        signal: requestSignal,
      })
    } catch (requestError) {
      if (requestError?.name === "AbortError") throw requestError
      throw new ShadowBotCloudError(`连不上 ShadowBot 云端（${normalizedBaseURL}）：${String(requestError?.message || requestError)}`, {
        status: 0,
        code: CODES.upstreamUnavailable,
      })
    }

    const responseText = await response.text()
    let responseData = null
    try {
      responseData = responseText ? JSON.parse(responseText) : null
    } catch {}

    return {
      status: response.status,
      ok: response.ok,
      text: responseText,
      data: responseData,
    }
  }

  async function chat({ model, messages, input, token: chatToken = token, roleCode = SHADOWBOT_ROLE_CODE, signal: chatSignal = signal } = {}) {
    const modelId = String(model || "").trim()
    if (!modelId) {
      throw new ShadowBotCloudError("缺少模型 ID", { status: 400, code: CODES.invalidRequest })
    }
    const messageList = messagesOf(messages, input)
    if (!messageList) {
      throw new ShadowBotCloudError("没有可发送的文本", { status: 400, code: CODES.invalidRequest })
    }
    if (!String(chatToken || "").trim()) {
      throw new ShadowBotCloudError(SIGN_IN_MESSAGE, {
        status: 401,
        code: CODES.signInRequired,
      })
    }

    const nativeChat = modelId === SHADOWBOT_NATIVE_MODEL_ID
    const responseRecord = await request(chatPathForModel(modelId), {
      method: "POST",
      token: chatToken,
      signal: chatSignal,
      body: nativeChat
        ? { user: nativeUserTextOf(messageList), recordList: [], roleCode }
        : { roleCode, model: modelId, stream: false, messages: messageList },
    })

    if (!responseRecord.ok) {
      const failureMessage = messageOf(responseRecord.data, `ShadowBot 云端返回 HTTP ${responseRecord.status}`)
      const failureStatus = responseRecord.status === 401 || responseRecord.status === 403 ? 401 : responseRecord.status
      throw new ShadowBotCloudError(failureMessage, {
        status: failureStatus,
        code: failureStatus === 401 ? CODES.signInRequired : CODES.upstreamError,
        body: responseRecord.text.slice(0, 2000),
      })
    }

    return parseChatCompletion(responseRecord.data, responseRecord.text)
  }

  return { baseURL: normalizedBaseURL, request, chat }
}
