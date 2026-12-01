import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { basename } from "node:path"
import test from "node:test"

import {
  BROWSER_ENV,
  BROWSER_PROFILE_PREFIX,
  SHADOWBOT_CONSOLE_LOGIN_URL,
  SHADOWBOT_TOKEN_STORAGE_KEYS,
  browserLogin,
  chromiumBrowserCandidates,
  findChromiumBrowser,
} from "../src/browser-login.mjs"

function createFakeRuntime({ storageSequence = [""], launchError = "", connectNullTimes = 0 } = {}) {
  const state = { launches: [], profileDirectories: [], closeCount: 0, expressions: [], connectCount: 0 }
  return {
    state,
    async launch({ executablePath, profileDirectory, url }) {
      state.launches.push({ executablePath, profileDirectory, url })
      state.profileDirectories.push(profileDirectory)
      if (launchError) throw new Error(launchError)
      return {
        port: 9222,
        isRunning: () => true,
        async close() {
          state.closeCount += 1
        },
      }
    },
    async connectPage() {
      state.connectCount += 1
      if (state.connectCount <= connectNullTimes) return null
      const storedValue = storageSequence[Math.min(state.connectCount - connectNullTimes - 1, storageSequence.length - 1)] ?? ""
      return {
        async evaluate(expression) {
          state.expressions.push(expression)
          return storedValue
        },
        async close() {},
      }
    },
  }
}

test("browserLogin 用临时 profile 打开登录页，读到 ACCESS_TOKEN 后校验并返回成功", async () => {
  const runtime = createFakeRuntime({ storageSequence: ["fake-console-token-0001"] })
  const verifiedTokens = []
  const result = await browserLogin({
    runtime,
    findBrowserImpl: () => "/fake/chrome",
    verifyToken: async (token) => {
      verifiedTokens.push(token)
      return { ok: true }
    },
  })

  assert.equal(result.type, "success")
  assert.equal(result.key, "fake-console-token-0001")
  assert.equal(result.access, "fake-console-token-0001")
  assert.equal(result.expires, 0)
  assert.equal(result.accountId, "浏览器登录")
  assert.deepEqual(verifiedTokens, ["fake-console-token-0001"])
  assert.equal(runtime.state.launches.length, 1)
  assert.equal(runtime.state.launches[0].url, SHADOWBOT_CONSOLE_LOGIN_URL)
  assert.ok(basename(runtime.state.launches[0].profileDirectory).startsWith(BROWSER_PROFILE_PREFIX))
  assert.equal(runtime.state.closeCount, 1)
  assert.equal(existsSync(runtime.state.launches[0].profileDirectory), false)
  assert.match(runtime.state.expressions[0], /"ACCESS_TOKEN"/u)
  assert.match(runtime.state.expressions[0], /"accessToken"/u)
  for (const storageKey of SHADOWBOT_TOKEN_STORAGE_KEYS) {
    assert.ok(runtime.state.expressions[0].includes(storageKey))
  }
})

test("browserLogin 兼容 accessToken 键并去掉 Bearer 前缀", async () => {
  const runtime = createFakeRuntime({ storageSequence: ["Bearer fake-console-token-0002"] })
  const result = await browserLogin({ runtime, findBrowserImpl: () => "/fake/chrome" })
  assert.equal(result.type, "success")
  assert.equal(result.key, "fake-console-token-0002")
  assert.equal(existsSync(runtime.state.launches[0].profileDirectory), false)
})

test("browserLogin 容忍尚未打开的页面，等页面出现后继续读 token", async () => {
  const runtime = createFakeRuntime({ storageSequence: ["fake-console-token-0003"], connectNullTimes: 2 })
  const result = await browserLogin({
    runtime,
    findBrowserImpl: () => "/fake/chrome",
    timeoutMs: 1000,
    pollIntervalMs: 10,
  })
  assert.equal(result.type, "success")
  assert.equal(result.key, "fake-console-token-0003")
})

test("没有浏览器时明确失败且不启动任何进程", async () => {
  const runtime = createFakeRuntime()
  const result = await browserLogin({ runtime, findBrowserImpl: () => "" })
  assert.equal(result.type, "failed")
  assert.match(result.error, /没有找到 Chromium 内核浏览器/u)
  assert.match(result.error, new RegExp(BROWSER_ENV, "u"))
  assert.equal(runtime.state.launches.length, 0)
  assert.equal(runtime.state.closeCount, 0)
})

test("等待登录超时时失败、关闭进程并删除临时 profile", async () => {
  const runtime = createFakeRuntime({ storageSequence: [""] })
  const result = await browserLogin({
    runtime,
    findBrowserImpl: () => "/fake/chrome",
    timeoutMs: 80,
    pollIntervalMs: 10,
  })
  assert.equal(result.type, "failed")
  assert.match(result.error, /等待登录超时/u)
  assert.equal(runtime.state.closeCount, 1)
  assert.equal(existsSync(runtime.state.launches[0].profileDirectory), false)
})

test("云端校验不通过时失败并带出校验错误，同一个 token 只校验一次", async () => {
  const runtime = createFakeRuntime({ storageSequence: ["fake-console-token-0004"] })
  let verificationCount = 0
  const result = await browserLogin({
    runtime,
    findBrowserImpl: () => "/fake/chrome",
    timeoutMs: 90,
    pollIntervalMs: 10,
    verifyToken: async () => {
      verificationCount += 1
      return { ok: false, message: "token 已过期" }
    },
  })
  assert.equal(result.type, "failed")
  assert.match(result.error, /token 已过期/u)
  assert.equal(verificationCount, 1)
  assert.equal(runtime.state.closeCount, 1)
  assert.equal(existsSync(runtime.state.launches[0].profileDirectory), false)
})

test("浏览器启动失败时返回结构化失败并删除临时 profile", async () => {
  const runtime = createFakeRuntime({ launchError: "浏览器未能启动" })
  const result = await browserLogin({ runtime, findBrowserImpl: () => "/fake/chrome" })
  assert.equal(result.type, "failed")
  assert.match(result.error, /浏览器未能启动/u)
  assert.equal(runtime.state.launches.length, 1)
  assert.equal(existsSync(runtime.state.launches[0].profileDirectory), false)
})

test("浏览器登录被取消时返回结构化失败且不启动浏览器", async () => {
  const runtime = createFakeRuntime({ storageSequence: [""] })
  const controller = new AbortController()
  controller.abort()
  const result = await browserLogin({
    runtime,
    findBrowserImpl: () => "/fake/chrome",
    signal: controller.signal,
  })
  assert.equal(result.type, "failed")
  assert.match(result.error, /已取消/u)
  assert.equal(runtime.state.launches.length, 0)
})

test("浏览器候选覆盖 Windows 常见 Chromium 内核与三大平台", () => {
  const windowsCandidates = chromiumBrowserCandidates("win32", {
    LOCALAPPDATA: "X:\\AppData\\Local",
    APPDATA: "X:\\AppData\\Roaming",
    PROGRAMFILES: "X:\\Program Files",
    "PROGRAMFILES(X86)": "X:\\Program Files (x86)",
  })
  assert.ok(windowsCandidates.some((candidatePath) => candidatePath.endsWith("chrome.exe")))
  assert.ok(windowsCandidates.some((candidatePath) => candidatePath.endsWith("msedge.exe")))
  assert.ok(windowsCandidates.some((candidatePath) => candidatePath.endsWith("360ChromeX.exe")))
  assert.ok(windowsCandidates.some((candidatePath) => candidatePath.endsWith("QQBrowser.exe")))
  assert.ok(windowsCandidates.some((candidatePath) => candidatePath.endsWith("brave.exe")))
  assert.ok(windowsCandidates.some((candidatePath) => candidatePath.endsWith("vivaldi.exe")))
  assert.ok(windowsCandidates.some((candidatePath) => candidatePath.endsWith("opera.exe")))

  assert.ok(chromiumBrowserCandidates("darwin", {}).some((candidatePath) => candidatePath.includes("Google Chrome.app")))
  assert.ok(chromiumBrowserCandidates("darwin", {}).some((candidatePath) => candidatePath.includes("Microsoft Edge.app")))
  assert.ok(chromiumBrowserCandidates("linux", {}).some((candidatePath) => candidatePath.includes("chromium")))
  assert.ok(chromiumBrowserCandidates("linux", {}).some((candidatePath) => candidatePath.includes("microsoft-edge")))
})

test("findChromiumBrowser 优先使用 SHADOWBOT_BROWSER 指定的路径", () => {
  const overridePath = "/custom/chromium"
  const environment = { [BROWSER_ENV]: overridePath }
  assert.equal(chromiumBrowserCandidates("linux", environment)[0], overridePath)
  assert.equal(
    findChromiumBrowser({
      platformName: "linux",
      environment,
      exists: (candidatePath) => candidatePath === overridePath,
    }),
    overridePath,
  )
  assert.equal(findChromiumBrowser({ platformName: "linux", environment: {}, exists: () => false }), "")
})
