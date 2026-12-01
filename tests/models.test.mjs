import assert from "node:assert/strict"
import test from "node:test"

import { MODEL_DEFS, PROVIDER, PROVIDER_NAME, modelsForConfig, modelsForProvider } from "../src/models.mjs"
import { SHADOWBOT_BASE_URL } from "../src/transport.mjs"

const EXPECTED_MODEL_IDS = ["deepseek-v4.1-flash", "glm-5.3-flash", "gpt-6-luna", "gpt-6.1-sol", "deepseek-v4.1-flash-1017", "deepseek-v4.1-flash-1017-magic"]

test("模型表就是 ShadowBot 云端内置的四个模型", () => {
  assert.deepEqual(
    MODEL_DEFS.map((modelDef) => modelDef.id),
    EXPECTED_MODEL_IDS,
  )
  assert.equal(PROVIDER, "shadowbot")
  assert.equal(PROVIDER_NAME, "影刀 ShadowBot")
  assert.equal(SHADOWBOT_BASE_URL, "https://api.winrobot360.com")
})

test("模型条目指向云端基址，规格来自模型目录", () => {
  const catalog = modelsForConfig()
  assert.equal(Object.keys(catalog).length, EXPECTED_MODEL_IDS.length)
  for (const modelId of EXPECTED_MODEL_IDS) {
    const modelRecord = catalog[modelId]
    assert.equal(modelRecord.id, modelId)
    assert.equal(modelRecord.api.id, modelId)
    assert.equal(modelRecord.api.url, SHADOWBOT_BASE_URL)
    assert.equal(modelRecord.api.npm, "@ai-sdk/openai-compatible")
    assert.equal(modelRecord.status, "active")
    assert.notDeepEqual(modelRecord.variants, {})
    assert.notDeepEqual(modelRecord.limit, { context: 0, output: 0 })
  }
})

test("模型能力与上限按目录写，不把未知能力写成 true", () => {
  const catalog = modelsForConfig()
  assert.deepEqual(catalog["deepseek-v4.1-flash"].limit, { context: 1_000_000, output: 384_000 })
  assert.deepEqual(catalog["glm-5.3-flash"].limit, { context: 1_000_000, output: 131_072 })
  assert.deepEqual(catalog["gpt-6-luna"].limit, { context: 1_050_000, output: 128_000 })
  assert.deepEqual(catalog["gpt-6.1-sol"].limit, { context: 1_050_000, output: 128_000 })
  assert.equal(catalog["deepseek-v4.1-flash"].capabilities.toolcall, true)
  assert.equal(catalog["deepseek-v4.1-flash"].capabilities.attachment, true)
  assert.equal(catalog["glm-5.3-flash"].capabilities.input.video, true)
  assert.equal(catalog["gpt-6-luna"].capabilities.input.pdf, true)
  assert.equal(catalog["gpt-6.1-sol"].capabilities.temperature, false)
  assert.deepEqual(catalog["deepseek-v4.1-flash"].variants, {
    low: { reasoningEffort: "low" },
    high: { reasoningEffort: "high" },
    max: { reasoningEffort: "max" },
  })
})

test("modelsForProvider 与 modelsForConfig 返回独立目录", () => {
  const configCatalog = modelsForConfig()
  const providerCatalog = modelsForProvider()
  assert.notEqual(configCatalog, providerCatalog)
  configCatalog["deepseek-v4.1-flash"].name = "changed"
  assert.equal(providerCatalog["deepseek-v4.1-flash"].name, "DeepSeek V4.1 Flash")
})
