import { SHADOWBOT_BASE_URL, createTransport } from "./transport.mjs"

export const SHADOWBOT_ACCOUNT_INFO_PATH = "/api/v1/user/info/rich"
export const SHADOWBOT_CHAT_QUOTA_PATH = "/api/v1/ai/chat/config/query"

const PLAN_DISPLAY_NAMES = new Map([["Startup Edition", "创业版"]])

const EMPTY_ACCOUNT_PROFILE = Object.freeze({
  accountId: "",
  name: "",
  uuid: "",
  phone: "",
  plan: "",
  expiresAt: "",
  remainDays: 0,
})

function emptyAccountProfile() {
  return { ...EMPTY_ACCOUNT_PROFILE }
}

function planDisplayName(gradeName) {
  const rawPlanName = String(gradeName ?? "").trim()
  return PLAN_DISPLAY_NAMES.get(rawPlanName) || rawPlanName
}

function textFieldOf(record, fieldName) {
  const fieldValue = record?.[fieldName]
  return typeof fieldValue === "string" ? fieldValue.trim() : ""
}

export async function fetchAccountProfile(token, { fetchImpl = fetch, signal } = {}) {
  const accessToken = String(token ?? "").trim()
  if (!accessToken) return emptyAccountProfile()

  let accountInfoResponse
  try {
    accountInfoResponse = await createTransport({ baseURL: SHADOWBOT_BASE_URL, fetchImpl }).request(
      SHADOWBOT_ACCOUNT_INFO_PATH,
      { method: "GET", token: accessToken, signal },
    )
  } catch {
    return emptyAccountProfile()
  }
  if (!accountInfoResponse.ok) return emptyAccountProfile()

  const accountData = accountInfoResponse.data?.data ?? accountInfoResponse.data
  if (!accountData || typeof accountData !== "object") return emptyAccountProfile()

  const name = textFieldOf(accountData, "name")
  const uuid = textFieldOf(accountData, "uuid")
  const phone = textFieldOf(accountData, "phone")
  const remainDays = Number(accountData.remainDays)
  return {
    accountId: name || phone || uuid,
    name,
    uuid,
    phone,
    plan: planDisplayName(accountData.gradeName),
    expiresAt: textFieldOf(accountData, "expiredTime"),
    remainDays: Number.isFinite(remainDays) ? remainDays : 0,
  }
}

export async function fetchChatQuota(token, { fetchImpl = fetch, signal, roleCode = "copilot" } = {}) {
  const accessToken = String(token ?? "").trim()
  if (!accessToken) return null

  let quotaResponse
  try {
    quotaResponse = await createTransport({ baseURL: SHADOWBOT_BASE_URL, fetchImpl }).request(SHADOWBOT_CHAT_QUOTA_PATH, {
      method: "POST",
      token: accessToken,
      body: { roleCode },
      signal,
    })
  } catch {
    return null
  }
  if (!quotaResponse.ok) return null

  const quotaData = quotaResponse.data?.data
  if (!quotaData || typeof quotaData !== "object") return null
  const used = Number(quotaData.usedChatTimes)
  const limit = Number(quotaData.chatLimitTimes)
  if (!Number.isFinite(used) || !Number.isFinite(limit) || limit <= 0) return null
  return {
    used,
    limit,
    available: Math.max(0, limit - used),
    refreshAt: textFieldOf(quotaData, "weeklyQuotaRefreshTime"),
  }
}
