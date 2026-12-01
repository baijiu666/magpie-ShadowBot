import { SHADOWBOT_BASE_URL } from "./transport.mjs"

export const PROVIDER = "shadowbot"
export const PROVIDER_NAME = "影刀 ShadowBot"
export const PROVIDER_SDK = "@ai-sdk/openai-compatible"

export const MODEL_DEFS = Object.freeze([
  {
    id: "deepseek-v4.1-flash",
    name: "DeepSeek V4.1 Flash",
    context: 1_000_000,
    output: 384_000,
    reasoning: ["low", "high", "max"],
    temperature: true,
    toolcall: true,
    image: true,
    video: false,
    pdf: false,
  },
  {
    id: "glm-5.3-flash",
    name: "GLM 5.3 Flash",
    context: 1_000_000,
    output: 131_072,
    reasoning: ["low", "high", "max"],
    temperature: true,
    toolcall: true,
    image: true,
    video: true,
    pdf: false,
  },
  {
    id: "gpt-6-luna",
    name: "GPT6 Luna",
    context: 1_050_000,
    output: 128_000,
    reasoning: ["none", "low", "medium", "high", "xhigh", "max"],
    temperature: true,
    toolcall: true,
    image: true,
    video: false,
    pdf: true,
  },
  {
    id: "gpt-6.1-sol",
    name: "GPT6.1 Sol",
    context: 1_050_000,
    output: 128_000,
    reasoning: ["low", "medium", "high", "xhigh", "max"],
    temperature: false,
    toolcall: true,
    image: true,
    video: false,
    pdf: true,
  },
  {
    id: "deepseek-v4.1-flash-1017",
    name: "DeepSeek V4.1 Flash 1017（经典）",
    context: 1_000_000,
    output: 384_000,
    reasoning: ["low", "high", "max"],
    temperature: true,
    toolcall: false,
    image: false,
    video: false,
    pdf: false,
  },
  {
    id: "deepseek-v4.1-flash-1017-magic",
    name: "影刀指令助手（100 次额度）",
    context: 1_000_000,
    output: 384_000,
    reasoning: ["low", "high", "max"],
    temperature: true,
    toolcall: false,
    image: false,
    video: false,
    pdf: false,
  },
])

function variantsOf(reasoningLevels) {
  const variants = {}
  for (const effort of reasoningLevels) {
    if (effort === "none") continue
    variants[effort] = { reasoningEffort: effort }
  }
  return variants
}

export function modelEntry({ id, name, context = 0, output = 0, reasoning = [], temperature = false, toolcall = false, image = false, video = false, pdf = false }) {
  return {
    id,
    name: name || id,
    api: { id, url: SHADOWBOT_BASE_URL, npm: PROVIDER_SDK },
    status: "active",
    variants: variantsOf(reasoning),
    cost: { input: 0, output: 0, cache: { read: 0, write: 0 } },
    limit: { context, output },
    modalities: { input: ["text", ...(image ? ["image"] : []), ...(video ? ["video"] : []), ...(pdf ? ["pdf"] : [])], output: ["text"] },
    capabilities: {
      temperature,
      reasoning: reasoning.length > 0,
      toolcall,
      attachment: image || pdf,
      input: { text: true, image, audio: false, video, pdf },
      output: { text: true, image: false, video: false },
    },
  }
}

export function modelsForConfig() {
  const catalog = {}
  for (const modelDef of MODEL_DEFS) catalog[modelDef.id] = modelEntry(modelDef)
  return catalog
}

export const modelsForProvider = modelsForConfig
