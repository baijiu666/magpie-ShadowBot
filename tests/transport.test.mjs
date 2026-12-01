import assert from "node:assert/strict"
import test from "node:test"

import {
  SHADOWBOT_BASE_URL,
  SHADOWBOT_CHAT_COMPLETIONS_PATH,
  SHADOWBOT_CHAT_RESPONSES_PATH,
  SHADOWBOT_ROLE_CODE,
  ShadowBotCloudError,
  chatPathForModel,
  createTransport,
  parseChatCompletion,
} from "../src/transport.mjs"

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
        message: { role: "assistant", content: "云端回答", reasoning_content: "先想一想" },
        finish_reason: "stop",
      },
    ],
    usage: { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18 },
  }
}

function responsesPayload(model = "gpt-6-luna") {
  return {
    model,
    status: "completed",
    output: [
      { type: "reasoning", summary: [] },
      {
        type: "message",
        role: "assistant",
        content: [
          { type: "output_text", text: "直连" },
          { type: "output_text", text: "回答" },
        ],
      },
    ],
    usage: { input_tokens: 12, output_tokens: 5, total_tokens: 17 },
  }
}

test("非 gpt 模型发到 completions，带 messages、model、roleCode 与 Bearer token", async () => {
  const calls = []
  const transport = createTransport({
    fetchImpl: async (requestUrl, requestInit) => {
      calls.push({ requestUrl, requestInit })
      return jsonResponse(completionsPayload())
    },
  })
  const messages = [
    { role: "system", content: "你是助手" },
    { role: "user", content: "你好" },
  ]

  const completion = await transport.chat({
    model: "deepseek-v4.1-flash",
    messages,
    token: "token-value",
    signal: AbortSignal.timeout(1000),
  })

  assert.equal(calls.length, 1)
  assert.equal(calls[0].requestUrl, `${SHADOWBOT_BASE_URL}${SHADOWBOT_CHAT_COMPLETIONS_PATH}`)
  assert.equal(calls[0].requestInit.method, "POST")
  assert.equal(calls[0].requestInit.headers.get("authorization"), "Bearer token-value")
  assert.equal(calls[0].requestInit.headers.get("content-type"), "application/json")
  assert.equal(calls[0].requestInit.headers.get("accept"), "application/json")
  assert.ok(calls[0].requestInit.signal)
  const requestBody = JSON.parse(calls[0].requestInit.body)
  assert.deepEqual(requestBody, {
    roleCode: SHADOWBOT_ROLE_CODE,
    model: "deepseek-v4.1-flash",
    stream: false,
    messages,
  })
  for (const forbiddenField of ["chatId", "sessionId", "appId"]) {
    assert.equal(Object.hasOwn(requestBody, forbiddenField), false)
  }
  assert.equal(completion.content, "云端回答")
  assert.equal(completion.reasoning, "先想一想")
  assert.equal(completion.finishReason, "stop")
  assert.equal(completion.model, "deepseek-v4.1-flash")
  assert.deepEqual(completion.usage, { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18 })
})

test("四种模型按 gpt 前缀选择 completions 或 responses 路径", async () => {
  const modelExpectations = [
    ["deepseek-v4.1-flash", SHADOWBOT_CHAT_COMPLETIONS_PATH],
    ["glm-5.3-flash", SHADOWBOT_CHAT_COMPLETIONS_PATH],
    ["gpt-6-luna", SHADOWBOT_CHAT_RESPONSES_PATH],
    ["gpt-6.1-sol", SHADOWBOT_CHAT_RESPONSES_PATH],
  ]
  const calls = []
  const transport = createTransport({
    token: "token-value",
    fetchImpl: async (requestUrl, requestInit) => {
      calls.push({ requestUrl, requestInit })
      const requestModel = JSON.parse(requestInit.body).model
      return jsonResponse(requestModel.startsWith("gpt-") ? responsesPayload(requestModel) : completionsPayload(requestModel))
    },
  })

  for (const [modelId, expectedPath] of modelExpectations) {
    await transport.chat({ model: modelId, messages: [{ role: "user", content: "你好" }] })
    const latestCall = calls.at(-1)
    assert.equal(latestCall.requestUrl, `${SHADOWBOT_BASE_URL}${expectedPath}`)
    assert.equal(JSON.parse(latestCall.requestInit.body).model, modelId)
  }
  assert.equal(calls.length, modelExpectations.length)
  for (const [modelId, expectedPath] of modelExpectations) {
    assert.equal(chatPathForModel(modelId), expectedPath)
  }
})

test("gpt 模型解析 responses 的 output[].content[].text 与 usage", async () => {
  const calls = []
  const transport = createTransport({
    fetchImpl: async (requestUrl, requestInit) => {
      calls.push({ requestUrl, requestInit })
      return jsonResponse(responsesPayload("gpt-6.1-sol"))
    },
  })

  const completion = await transport.chat({ model: "gpt-6.1-sol", messages: [{ role: "user", content: "你好" }], token: "token-value" })

  assert.equal(calls[0].requestUrl, `${SHADOWBOT_BASE_URL}${SHADOWBOT_CHAT_RESPONSES_PATH}`)
  assert.equal(completion.content, "直连回答")
  assert.equal(completion.reasoning, "")
  assert.equal(completion.finishReason, "stop")
  assert.equal(completion.model, "gpt-6.1-sol")
  assert.deepEqual(completion.usage, { prompt_tokens: 12, completion_tokens: 5, total_tokens: 17 })
})

test("input 兜底包装成单条 user 消息，messages 优先", async () => {
  const calls = []
  const transport = createTransport({
    token: "token-value",
    fetchImpl: async (requestUrl, requestInit) => {
      calls.push({ requestUrl, requestInit })
      return jsonResponse(completionsPayload())
    },
  })

  await transport.chat({ model: "deepseek-v4.1-flash", input: "你好" })
  assert.deepEqual(JSON.parse(calls[0].requestInit.body).messages, [{ role: "user", content: "你好" }])

  const explicitMessages = [{ role: "user", content: "来自 messages" }]
  await transport.chat({ model: "deepseek-v4.1-flash", messages: explicitMessages, input: "忽略这段" })
  assert.deepEqual(JSON.parse(calls[1].requestInit.body).messages, explicitMessages)
})

test("允许覆盖基址，仍走同一组云端路径", async () => {
  const calls = []
  const transport = createTransport({
    baseURL: "https://proxy.example.test/",
    token: "token-value",
    fetchImpl: async (requestUrl) => {
      calls.push(requestUrl)
      return jsonResponse(completionsPayload())
    },
  })

  await transport.chat({ model: "deepseek-v4.1-flash", input: "你好" })

  assert.equal(transport.baseURL, "https://proxy.example.test")
  assert.equal(calls[0], `https://proxy.example.test${SHADOWBOT_CHAT_COMPLETIONS_PATH}`)
})

test("缺少 token 时报告 sign_in_required 且不联网", async () => {
  let requestCount = 0
  const transport = createTransport({
    fetchImpl: async () => {
      requestCount += 1
      return jsonResponse(completionsPayload())
    },
  })

  await assert.rejects(
    () => transport.chat({ model: "deepseek-v4.1-flash", input: "你好" }),
    (error) => {
      assert.ok(error instanceof ShadowBotCloudError)
      assert.equal(error.status, 401)
      assert.equal(error.code, "sign_in_required")
      assert.match(error.message, /SHADOWBOT_ACCESS_TOKEN/u)
      return true
    },
  )
  assert.equal(requestCount, 0)
})

test("缺少模型或空消息被拒绝，不发请求", async () => {
  let requestCount = 0
  const transport = createTransport({
    token: "token-value",
    fetchImpl: async () => {
      requestCount += 1
      return jsonResponse(completionsPayload())
    },
  })

  await assert.rejects(() => transport.chat({ messages: [{ role: "user", content: "你好" }] }), /缺少模型 ID/u)
  await assert.rejects(() => transport.chat({ model: "deepseek-v4.1-flash", messages: [], input: "   " }), /没有可发送的文本/u)
  assert.equal(requestCount, 0)
})

test("云端 401 与 403 都转成 sign_in_required，并保留上游 msg", async () => {
  for (const upstreamStatus of [401, 403]) {
    const transport = createTransport({
      fetchImpl: async () =>
        jsonResponse({ success: false, msg: "token 已过期" }, upstreamStatus),
    })

    await assert.rejects(
      () => transport.chat({ model: "deepseek-v4.1-flash", input: "你好", token: "expired-token" }),
      (error) => {
        assert.equal(error.status, 401)
        assert.equal(error.code, "sign_in_required")
        assert.match(error.message, /token 已过期/u)
        return true
      },
    )
  }
})

test("云端 500 转成 upstream_error，并保留状态码与消息", async () => {
  const transport = createTransport({
    fetchImpl: async () => jsonResponse({ message: "服务繁忙" }, 500),
  })

  await assert.rejects(
    () => transport.chat({ model: "deepseek-v4.1-flash", input: "你好", token: "token-value" }),
    (error) => {
      assert.equal(error.status, 500)
      assert.equal(error.code, "upstream_error")
      assert.match(error.message, /服务繁忙/u)
      return true
    },
  )
})

test("HTTP 200 但 success 为 false 时按 upstream_error 抛出，保留 msg", async () => {
  const transport = createTransport({
    fetchImpl: async () => jsonResponse({ success: false, code: 500, msg: "模型暂时不可用" }),
  })

  await assert.rejects(
    () => transport.chat({ model: "gpt-6-luna", input: "你好", token: "token-value" }),
    (error) => {
      assert.equal(error.status, 502)
      assert.equal(error.code, "upstream_error")
      assert.match(error.message, /模型暂时不可用/u)
      return true
    },
  )
})

test("HTTP 200 但 code 不是 200 时按 upstream_error 抛出，保留 msg", async () => {
  const transport = createTransport({
    fetchImpl: async () => jsonResponse({ code: 401, msg: "登录状态失效" }),
  })

  await assert.rejects(
    () => transport.chat({ model: "glm-5.3-flash", input: "你好", token: "token-value" }),
    (error) => {
      assert.equal(error.status, 502)
      assert.equal(error.code, "upstream_error")
      assert.match(error.message, /登录状态失效/u)
      return true
    },
  )
})

test("网络失败转成 upstream_unavailable", async () => {
  const transport = createTransport({
    fetchImpl: async () => {
      throw new TypeError("connect ECONNREFUSED")
    },
  })

  await assert.rejects(
    () => transport.chat({ model: "deepseek-v4.1-flash", input: "你好", token: "token-value" }),
    (error) => {
      assert.equal(error.status, 0)
      assert.equal(error.code, "upstream_unavailable")
      assert.match(error.message, /连不上 ShadowBot 云端/u)
      return true
    },
  )
})

test("parseChatCompletion 解析 completions 的 message 与 usage", () => {
  const completion = parseChatCompletion({
    code: 200,
    data: {
      model: "glm-5.3-flash",
      choices: [{ message: { content: [{ type: "text", text: "分片" }, { type: "text", text: "文本" }], reasoning_content: "思考" }, finish_reason: "length" }],
      usage: { prompt_tokens: 4, completion_tokens: 6 },
    },
  })

  assert.equal(completion.content, "分片文本")
  assert.equal(completion.reasoning, "思考")
  assert.equal(completion.finishReason, "length")
  assert.equal(completion.model, "glm-5.3-flash")
  assert.deepEqual(completion.usage, { prompt_tokens: 4, completion_tokens: 6, total_tokens: 10 })
})

test("parseChatCompletion 解析 responses 的 output_text 与 input/output usage", () => {
  const completion = parseChatCompletion(responsesPayload("gpt-6-luna"))

  assert.equal(completion.content, "直连回答")
  assert.equal(completion.reasoning, "")
  assert.equal(completion.finishReason, "stop")
  assert.equal(completion.model, "gpt-6-luna")
  assert.deepEqual(completion.usage, { prompt_tokens: 12, completion_tokens: 5, total_tokens: 17 })
})

test("parseChatCompletion 把 responses 的 incomplete 状态表示成 length", () => {
  const completion = parseChatCompletion({
    model: "gpt-6.1-sol",
    status: "incomplete",
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: "未完成" }] }],
    usage: { input_tokens: 2, output_tokens: 1, total_tokens: 3 },
  })

  assert.equal(completion.finishReason, "length")
  assert.equal(completion.usage.total_tokens, 3)
})

test("响应缺少 choices、output 或 message 时报 upstream_error", async () => {
  const transport = createTransport({
    fetchImpl: async () => jsonResponse({ model: "gpt-6-luna", output: [] }),
  })

  await assert.rejects(
    () => transport.chat({ model: "gpt-6-luna", input: "你好", token: "token-value" }),
    (error) => {
      assert.equal(error.status, 502)
      assert.equal(error.code, "upstream_error")
      assert.match(error.message, /choices 或 output/u)
      return true
    },
  )

  assert.throws(
    () => parseChatCompletion({ code: 200, data: {} }),
    (error) => {
      assert.equal(error.code, "upstream_error")
      assert.match(error.message, /choices 或 output/u)
      return true
    },
  )
})

test("createTransport 对缺少 baseURL 或 fetchImpl 立即报错", () => {
  assert.throws(() => createTransport({ baseURL: "", fetchImpl: async () => jsonResponse({}) }), /baseURL/u)
  assert.throws(() => createTransport({ baseURL: SHADOWBOT_BASE_URL, fetchImpl: null }), /fetchImpl/u)
})
