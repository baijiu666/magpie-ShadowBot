import { SHADOWBOT_BASE_URL, createTransport } from "./transport.mjs"

export const SHADOWBOT_ACCOUNT_INFO_PATH = "/api/v1/user/info/rich"
export const SHADOWBOT_WALLET_PAGE_PATH = "/api/v1/trade/wallet/page"

const PLAN_DISPLAY_NAMES = new Map([["Startup Edition", "创业版"]])
const SERVICE_POINTS_PRODUCT = "ai-power"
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

  const servicePointsWallet = walletList.find((walletRecord) => walletRecord?.product === SERVICE_POINTS_PRODUCT)
  if (servicePointsWallet) return totalPointsOf(servicePointsWallet)
  return walletList.reduce((totalPoints, walletRecord) => totalPoints + pointSumOf(walletRecord), 0)
}
