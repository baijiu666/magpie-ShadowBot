import { SHADOWBOT_BASE_URL, createTransport } from "./transport.mjs"

export const SHADOWBOT_ACCOUNT_INFO_PATH = "/api/v1/user/info/rich"
export const SHADOWBOT_WALLET_PAGE_PATH = "/api/v1/trade/wallet/page"
export const SHADOWBOT_CHAT_QUOTA_PATH = "/api/v1/ai/chat/config/query"

const PLAN_DISPLAY_NAMES = new Map([["Startup Edition", "创业版"]])
const WALLET_PAGE_REQUEST = { page: 1, size: 50 }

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

function pointSumOf(walletRecord) {
  const quotaItems = Array.isArray(walletRecord?.pointQuotaDOList) ? walletRecord.pointQuotaDOList : []
  return quotaItems.reduce((totalPoints, quotaItem) => totalPoints + (Number(quotaItem?.pointQuota) || 0), 0)
}

function totalPointsOf(walletRecord) {
  const totalPointQuota = Number(walletRecord?.totalPointQuota)
  return Number.isFinite(totalPointQuota) ? totalPointQuota : pointSumOf(walletRecord)
}

function walletDisplayName(walletRecord) {
  const product = String(walletRecord?.product ?? "").trim()
  if (product === "ai-power") return "增值服务积分"
  if (product === "rpa") return "RPA积分"
  const walletName = String(walletRecord?.walletName ?? "").trim()
  return walletName || product || "积分"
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

export async function fetchWalletPoints(token, { fetchImpl = fetch, signal } = {}) {
  const accessToken = String(token ?? "").trim()
  if (!accessToken) return null

  let walletResponse
  try {
    walletResponse = await createTransport({ baseURL: SHADOWBOT_BASE_URL, fetchImpl }).request(SHADOWBOT_WALLET_PAGE_PATH, {
      method: "POST",
      token: accessToken,
      body: WALLET_PAGE_REQUEST,
      signal,
    })
  } catch {
    return null
  }
  if (!walletResponse.ok) return null

  const walletList = Array.isArray(walletResponse.data?.data) ? walletResponse.data.data : null
  if (!walletList) return null

  return walletList.map((walletRecord) => ({
    name: walletDisplayName(walletRecord),
    product: String(walletRecord?.product ?? "").trim(),
    points: totalPointsOf(walletRecord),
  }))
}
