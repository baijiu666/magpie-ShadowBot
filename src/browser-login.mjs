import { execFileSync, spawn } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { isTokenShaped, normalizeShadowBotToken } from "./credential.mjs"

export const SHADOWBOT_CONSOLE_LOGIN_URL = "https://rpa-client.yingdao.com/login"
export const SHADOWBOT_TOKEN_STORAGE_KEYS = Object.freeze(["ACCESS_TOKEN", "accessToken", "token"])
export const BROWSER_LOGIN_TIMEOUT_MS = 5 * 60 * 1000
export const BROWSER_POLL_INTERVAL_MS = 1500
export const BROWSER_START_TIMEOUT_MS = 15 * 1000
export const BROWSER_DEBUG_TIMEOUT_MS = 5 * 1000
export const BROWSER_ENV = "SHADOWBOT_BROWSER"
export const BROWSER_PROFILE_PREFIX = "magpie-shadowbot-"

const CONSOLE_TOKEN_EXPRESSION =
  `(() => { for (const storageKey of ${JSON.stringify(SHADOWBOT_TOKEN_STORAGE_KEYS)}) { const storedValue = localStorage.getItem(storageKey); if (storedValue) return storedValue } return "" })()`

const WINDOWS_REGISTRY_EXECUTABLES = [
  "chrome.exe",
  "msedge.exe",
  "360ChromeX.exe",
  "360chrome.exe",
  "360se.exe",
  "QQBrowser.exe",
  "brave.exe",
  "vivaldi.exe",
  "opera.exe",
  "SogouExplorer.exe",
  "2345Explorer.exe",
  "liebao.exe",
  "UCBrowser.exe",
  "Quark.exe",
  "browser.exe",
]

function windowsBrowserPaths(environment) {
  const localAppData = environment?.LOCALAPPDATA || ""
  const roamingAppData = environment?.APPDATA || ""
  const programFiles = environment?.PROGRAMFILES || "C:\\Program Files"
  const programFilesX86 = environment?.["PROGRAMFILES(X86)"] || environment?.["ProgramFiles(x86)"] || "C:\\Program Files (x86)"
  const underRoot = (rootPath, pathParts) => (rootPath ? join(rootPath, ...pathParts) : "")
  return [
    underRoot(programFiles, ["Google", "Chrome", "Application", "chrome.exe"]),
    underRoot(programFilesX86, ["Google", "Chrome", "Application", "chrome.exe"]),
    underRoot(localAppData, ["Google", "Chrome", "Application", "chrome.exe"]),
    underRoot(localAppData, ["Chromium", "Application", "chrome.exe"]),
    underRoot(programFiles, ["Chromium", "Application", "chrome.exe"]),
    underRoot(programFiles, ["Microsoft", "Edge", "Application", "msedge.exe"]),
    underRoot(programFilesX86, ["Microsoft", "Edge", "Application", "msedge.exe"]),
    underRoot(localAppData, ["Microsoft", "Edge", "Application", "msedge.exe"]),
    underRoot(programFiles, ["BraveSoftware", "Brave-Browser", "Application", "brave.exe"]),
    underRoot(localAppData, ["BraveSoftware", "Brave-Browser", "Application", "brave.exe"]),
    underRoot(localAppData, ["Vivaldi", "Application", "vivaldi.exe"]),
    underRoot(localAppData, ["Programs", "Opera", "opera.exe"]),
    underRoot(localAppData, ["360ChromeX", "Chrome", "Application", "360ChromeX.exe"]),
    underRoot(localAppData, ["360Chrome", "Chrome", "Application", "360chrome.exe"]),
    underRoot(programFiles, ["360Chrome", "Chrome", "Application", "360chrome.exe"]),
    underRoot(programFilesX86, ["360Chrome", "Chrome", "Application", "360chrome.exe"]),
    underRoot(roamingAppData, ["secoresdk", "360se6", "Application", "360se.exe"]),
    underRoot(localAppData, ["360se", "Application", "360se.exe"]),
    underRoot(localAppData, ["Tencent", "QQBrowser", "Application", "QQBrowser.exe"]),
    underRoot(programFiles, ["Tencent", "QQBrowser", "QQBrowser.exe"]),
    underRoot(programFilesX86, ["Tencent", "QQBrowser", "QQBrowser.exe"]),
    underRoot(localAppData, ["SogouExplorer", "SogouExplorer.exe"]),
    underRoot(localAppData, ["2345Explorer", "2345Explorer.exe"]),
    underRoot(localAppData, ["liebao", "liebao.exe"]),
    underRoot(localAppData, ["UCBrowser", "Application", "UCBrowser.exe"]),
    underRoot(localAppData, ["Quark", "Quark.exe"]),
    underRoot(localAppData, ["Yandex", "YandexBrowser", "Application", "browser.exe"]),
  ].filter(Boolean)
}

export function chromiumBrowserCandidates(platformName = process.platform, environment = process.env) {
  const candidates = []
  const browserOverride = String(environment?.[BROWSER_ENV] || "").trim()
  if (browserOverride) candidates.push(browserOverride)

  if (platformName === "darwin") {
    candidates.push(
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
      "/Applications/Chromium.app/Contents/MacOS/Chromium",
      "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
      "/Applications/Vivaldi.app/Contents/MacOS/Vivaldi",
      "/Applications/Opera.app/Contents/MacOS/Opera",
    )
  } else if (platformName === "win32") {
    candidates.push(...windowsBrowserPaths(environment))
  } else {
    candidates.push(
      "/usr/bin/google-chrome-stable",
      "/usr/bin/google-chrome",
      "/opt/google/chrome/chrome",
      "/usr/bin/chromium",
      "/usr/bin/chromium-browser",
      "/snap/bin/chromium",
      "/usr/bin/microsoft-edge",
      "/usr/bin/microsoft-edge-stable",
      "/usr/bin/brave-browser",
      "/usr/bin/vivaldi",
      "/usr/bin/opera",
    )
  }
  return [...new Set(candidates)]
}

function windowsRegistryBrowserPath(executableName) {
  const registryPath = join(process.env.SystemRoot || "C:\\Windows", "System32", "reg.exe")
  const registryRoots = ["HKCU", "HKLM"]
  const registryTails = [
    `SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\${executableName}`,
    `SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\App Paths\\${executableName}`,
  ]
  for (const registryRoot of registryRoots) {
    for (const registryTail of registryTails) {
      try {
        const registryOutput = execFileSync(registryPath, ["query", `${registryRoot}\\${registryTail}`, "/ve"], {
          encoding: "utf8",
          timeout: 3000,
          windowsHide: true,
          stdio: ["ignore", "pipe", "ignore"],
        })
        const pathMatch = /REG_SZ\s+(.+?)\s*$/mu.exec(registryOutput)
        const executablePath = pathMatch?.[1]?.trim().replace(/^"|"$/gu, "")
        if (executablePath && existsSync(executablePath)) return executablePath
      } catch {}
    }
  }
  return ""
}

export function findChromiumBrowser({ platformName = process.platform, environment = process.env, exists = existsSync } = {}) {
  const foundCandidate = chromiumBrowserCandidates(platformName, environment).find((candidatePath) => exists(candidatePath))
  if (foundCandidate) return foundCandidate
  if (platformName !== "win32") return ""
  for (const executableName of WINDOWS_REGISTRY_EXECUTABLES) {
    const executablePath = windowsRegistryBrowserPath(executableName)
    if (executablePath) return executablePath
  }
  return ""
}

function abortableSleep(milliseconds, signal) {
  return new Promise((resolvePromise, rejectPromise) => {
    if (signal?.aborted) {
      rejectPromise(signal.reason instanceof Error ? signal.reason : new Error("浏览器登录已取消"))
      return
    }
    const abortHandler = () => {
      clearTimeout(timer)
      rejectPromise(signal?.reason instanceof Error ? signal.reason : new Error("浏览器登录已取消"))
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener?.("abort", abortHandler)
      resolvePromise()
    }, Math.max(0, milliseconds))
    signal?.addEventListener?.("abort", abortHandler, { once: true })
  })
}

function waitForChildExit(childProcess, timeoutMs) {
  if (childProcess.exitCode !== null || childProcess.signalCode !== null) return Promise.resolve()
  return new Promise((resolvePromise) => {
    const timer = setTimeout(() => {
      try { childProcess.kill("SIGKILL") } catch {}
      resolvePromise()
    }, timeoutMs)
    childProcess.once("exit", () => {
      clearTimeout(timer)
      resolvePromise()
    })
  })
}

async function removeDirectoryWithRetry(directoryPath) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      rmSync(directoryPath, { recursive: true, force: true })
      return
    } catch {
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 300 * (attempt + 1)))
    }
  }
}

function connectDebugSocket(webSocketUrl, { signal, timeoutMs = BROWSER_DEBUG_TIMEOUT_MS } = {}) {
  return new Promise((resolvePromise, rejectPromise) => {
    if (typeof WebSocket !== "function") {
      rejectPromise(new Error("当前 Node 运行时没有内置 WebSocket，浏览器登录不可用（需要 Node 22 及以上）"))
      return
    }
    const debugSocket = new WebSocket(webSocketUrl)
    const pendingCommands = new Map()
    let nextCommandId = 1
    let connectionFinished = false

    function finishConnection(error) {
      if (connectionFinished) return
      connectionFinished = true
      clearTimeout(connectTimer)
      signal?.removeEventListener?.("abort", handleAbort)
      const failure = error instanceof Error ? error : new Error(String(error))
      for (const pendingCommand of pendingCommands.values()) {
        clearTimeout(pendingCommand.timer)
        pendingCommand.reject(failure)
      }
      pendingCommands.clear()
      try { debugSocket.close() } catch {}
      rejectPromise(failure)
    }

    function handleAbort() {
      finishConnection(signal?.reason instanceof Error ? signal.reason : new Error("浏览器登录已取消"))
    }

    const connectTimer = setTimeout(() => finishConnection(new Error("连接浏览器调试端口超时")), timeoutMs)
    if (signal?.aborted) {
      handleAbort()
      return
    }
    signal?.addEventListener?.("abort", handleAbort, { once: true })

    debugSocket.onopen = () => {
      clearTimeout(connectTimer)
      resolvePromise({
        send(methodName, params) {
          if (connectionFinished) return Promise.reject(new Error("浏览器调试连接已关闭"))
          const commandId = nextCommandId
          nextCommandId += 1
          return new Promise((resolveCommand, rejectCommand) => {
            const commandTimer = setTimeout(() => {
              pendingCommands.delete(commandId)
              rejectCommand(new Error(`浏览器调试命令超时：${methodName}`))
            }, timeoutMs)
            pendingCommands.set(commandId, { resolve: resolveCommand, reject: rejectCommand, timer: commandTimer })
            try {
              debugSocket.send(JSON.stringify({ id: commandId, method: methodName, params: params ?? {} }))
            } catch (error) {
              clearTimeout(commandTimer)
              pendingCommands.delete(commandId)
              rejectCommand(error)
            }
          })
        },
        close() {
          finishConnection(new Error("浏览器调试连接已关闭"))
        },
      })
    }
    debugSocket.onmessage = (messageEvent) => {
      let messagePayload = null
      try {
        messagePayload = JSON.parse(typeof messageEvent.data === "string" ? messageEvent.data : String(messageEvent.data))
      } catch {
        return
      }
      const pendingCommand = messagePayload?.id ? pendingCommands.get(messagePayload.id) : null
      if (!pendingCommand) return
      clearTimeout(pendingCommand.timer)
      pendingCommands.delete(messagePayload.id)
      if (messagePayload.error) pendingCommand.reject(new Error(messagePayload.error.message || "浏览器调试命令失败"))
      else pendingCommand.resolve(messagePayload.result)
    }
    debugSocket.onerror = () => finishConnection(new Error("连不上浏览器的调试端口"))
    debugSocket.onclose = () => finishConnection(new Error("浏览器调试连接已关闭"))
  })
}

async function fetchDebugTargets(port, { fetchDebug = fetch, signal, timeoutMs = BROWSER_DEBUG_TIMEOUT_MS } = {}) {
  const requestSignal = signal
    ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)])
    : AbortSignal.timeout(timeoutMs)
  const debugResponse = await fetchDebug(`http://127.0.0.1:${port}/json/list`, { signal: requestSignal })
  if (!debugResponse.ok) return []
  const targetList = await debugResponse.json()
  return Array.isArray(targetList) ? targetList : []
}

export function createChromiumRuntime({ spawnImpl = spawn, fetchDebug = fetch, exists = existsSync } = {}) {
  return {
    async launch({ executablePath, profileDirectory, url, timeoutMs = BROWSER_START_TIMEOUT_MS, signal }) {
      const browserArguments = [
        `--user-data-dir=${profileDirectory}`,
        "--remote-debugging-port=0",
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-features=Translate",
        "--disable-blink-features=AutomationControlled",
        "--no-proxy-server",
        "--disable-popup-blocking",
        url,
      ]
      const portFilePath = join(profileDirectory, "DevToolsActivePort")
      const childProcess = spawnImpl(executablePath, browserArguments, { stdio: "ignore" })
      let spawnFailure = null
      let closeRequested = false
      childProcess.once("error", (error) => {
        spawnFailure ||= error
      })

      async function close() {
        if (closeRequested) return
        closeRequested = true
        if (process.platform === "win32" && childProcess.pid && childProcess.exitCode === null) {
          const taskkillPath = join(process.env.SystemRoot || "C:\\Windows", "System32", "taskkill.exe")
          try {
            execFileSync(taskkillPath, ["/pid", String(childProcess.pid), "/t", "/f"], {
              timeout: 5000,
              windowsHide: true,
              stdio: "ignore",
            })
          } catch {}
        }
        try { childProcess.kill("SIGTERM") } catch {}
        await waitForChildExit(childProcess, 5000)
      }

      const startDeadline = Date.now() + timeoutMs
      while (Date.now() < startDeadline) {
        if (spawnFailure) {
          await close()
          throw spawnFailure
        }
        if (exists(portFilePath)) {
          const debugPort = Number(readFileSync(portFilePath, "utf8").split(/\r?\n/u)[0])
          if (Number.isFinite(debugPort) && debugPort > 0) {
            return { port: debugPort, close, isRunning: () => childProcess.exitCode === null && !closeRequested }
          }
        }
        if (childProcess.exitCode !== null) {
          await close()
          throw new Error(
            `浏览器启动后立即退出（退出码 ${childProcess.exitCode}），登录未完成：请关掉刚弹出的浏览器窗口后重试，或改用「从本机导入」`,
          )
        }
        await abortableSleep(200, signal)
      }
      await close()
      throw new Error("浏览器没有打开调试端口")
    },

    async connectPage({ port, pageHost = "yingdao.com", signal, timeoutMs = BROWSER_DEBUG_TIMEOUT_MS }) {
      const targetList = await fetchDebugTargets(port, { fetchDebug, signal, timeoutMs })
      const pageTargets = targetList.filter((target) => target?.type === "page" && target.webSocketDebuggerUrl)
      const pageTarget =
        pageTargets.find((target) => String(target.url || "").includes(pageHost)) || pageTargets[0]
      if (!pageTarget) return null
      const debugClient = await connectDebugSocket(pageTarget.webSocketDebuggerUrl, { signal, timeoutMs })
      return {
        async evaluate(expression) {
          const evaluated = await debugClient.send("Runtime.evaluate", {
            expression,
            returnByValue: true,
            awaitPromise: false,
          })
          if (evaluated?.exceptionDetails) return ""
          const resultValue = evaluated?.result?.value
          return typeof resultValue === "string" ? resultValue : ""
        },
        close() {
          debugClient.close()
        },
      }
    },
  }
}

async function readConsoleToken({ port, runtime, signal, timeoutMs }) {
  let consolePage = null
  try {
    consolePage = await runtime.connectPage({ port, pageHost: "yingdao.com", signal, timeoutMs })
    if (!consolePage) return ""
    const storedValue = await consolePage.evaluate(CONSOLE_TOKEN_EXPRESSION)
    const token = normalizeShadowBotToken(storedValue)
    return isTokenShaped(token) ? token : ""
  } catch (error) {
    if (signal?.aborted) throw error
    return ""
  } finally {
    try { consolePage?.close?.() } catch {}
  }
}

export async function browserLogin({
  url = SHADOWBOT_CONSOLE_LOGIN_URL,
  executablePath = "",
  timeoutMs = BROWSER_LOGIN_TIMEOUT_MS,
  pollIntervalMs = BROWSER_POLL_INTERVAL_MS,
  startTimeoutMs = BROWSER_START_TIMEOUT_MS,
  debugTimeoutMs = BROWSER_DEBUG_TIMEOUT_MS,
  signal,
  environment = process.env,
  platformName = process.platform,
  findBrowserImpl = findChromiumBrowser,
  runtime = createChromiumRuntime(),
  verifyToken = async () => ({ ok: true }),
} = {}) {
  const browserExecutable = executablePath || findBrowserImpl({ platformName, environment })
  if (!browserExecutable) {
    return {
      type: "failed",
      error: `没有找到 Chromium 内核浏览器（Chrome / Edge / Chromium / Brave / Vivaldi / Opera / 360 / QQ 等）。装一个，或把环境变量 ${BROWSER_ENV} 指向浏览器可执行文件。`,
    }
  }

  let loginProfileDirectory = ""
  let browserSession = null
  try {
    if (signal?.aborted) throw new Error("浏览器登录已取消")
    loginProfileDirectory = mkdtempSync(join(tmpdir(), BROWSER_PROFILE_PREFIX))
    browserSession = await runtime.launch({
      executablePath: browserExecutable,
      profileDirectory: loginProfileDirectory,
      url,
      timeoutMs: startTimeoutMs,
      signal,
    })

    const loginDeadline = Date.now() + timeoutMs
    const rejectedTokens = new Set()
    let lastVerificationError = ""
    while (Date.now() < loginDeadline) {
      if (signal?.aborted) throw new Error("浏览器登录已取消")
      if (typeof browserSession?.isRunning === "function" && !browserSession.isRunning()) {
        return { type: "failed", error: "浏览器已关闭，登录未完成" }
      }
      const token = await readConsoleToken({ port: browserSession?.port, runtime, signal, timeoutMs: debugTimeoutMs })
      if (token && !rejectedTokens.has(token)) {
        try {
          const verification = await verifyToken(token)
          if (verification?.ok) {
            return {
              type: "success",
              access: token,
              key: token,
              expires: 0,
              accountId: "浏览器登录",
              metadata: { source: "browser" },
            }
          }
          rejectedTokens.add(token)
          lastVerificationError = String(verification?.message || "token 校验失败")
        } catch (error) {
          if (signal?.aborted) throw error
          lastVerificationError = String(error?.message || error)
        }
      }
      await abortableSleep(Math.min(pollIntervalMs, Math.max(0, loginDeadline - Date.now())), signal)
    }

    if (lastVerificationError) {
      return { type: "failed", error: `读到控制台 token，但云端校验没有通过：${lastVerificationError}` }
    }
    const timeoutDescription =
      timeoutMs >= 60_000 ? `${Math.round(timeoutMs / 60_000)} 分钟` : `${Math.max(1, Math.round(timeoutMs / 1000))} 秒`
    return {
      type: "failed",
      error: `等待登录超时（${timeoutDescription}）：请在弹出的浏览器窗口里完成 ShadowBot 控制台登录。`,
    }
  } catch (error) {
    return {
      type: "failed",
      error: signal?.aborted ? "浏览器登录已取消" : String(error?.message || error),
    }
  } finally {
    try {
      await browserSession?.close?.()
    } catch {}
    if (loginProfileDirectory) await removeDirectoryWithRetry(loginProfileDirectory)
  }
}
