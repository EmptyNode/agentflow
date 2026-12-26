const PROVIDER_DEFAULTS = Object.freeze({
  openai: {
    model: "gpt-4o-mini",
    baseURL: null,
  },
  gemini: {
    model: "gemini-2.5-flash",
    baseURL: "https://generativelanguage.googleapis.com/v1beta/openai/",
  },
  openrouter: {
    model: "openai/gpt-4o-mini",
    baseURL: "https://openrouter.ai/api/v1",
  },
});

export function resolveLlmConfig(config = {}) {
  const requested = (config.llmProvider || "auto").toLowerCase();

  const candidates = requested === "auto"
    ? ["openai", "gemini", "openrouter"]
    : [requested];

  for (const provider of candidates) {
    let apiKey = null;
    if (provider === "openai") apiKey = config.openaiApiKey || null;
    else if (provider === "gemini") apiKey = config.geminiApiKey || null;
    else if (provider === "openrouter") apiKey = config.openrouterApiKey || null;

    if (apiKey) {
      const defaults = PROVIDER_DEFAULTS[provider];
      return {
        active: true,
        provider,
        apiKey,
        model: config.llmModel || defaults.model,
        baseURL: config.llmBaseUrl || defaults.baseURL,
        timeoutMs: Number(config.llmTimeoutMs || 30000),
      };
    }
  }

  return {
    active: false,
    provider: "offline",
    apiKey: null,
    model: null,
    baseURL: null,
    timeoutMs: Number(config.llmTimeoutMs || 30000),
  };
}

export function getLlmStatus(config = {}) {
  const resolved = resolveLlmConfig(config);
  return {
    active: resolved.active,
    provider: resolved.provider,
    model: resolved.model,
  };
}

export async function createLlmModel(config = {}) {
  const resolved = resolveLlmConfig(config);
  if (!resolved.active) return { model: null, status: { active: false, provider: "offline", model: null } };

  const { ChatOpenAI } = await import("@langchain/openai");
  const modelOptions = {
    apiKey: resolved.apiKey,
    model: resolved.model,
    temperature: 0,
    timeout: resolved.timeoutMs,
  };
  if (resolved.baseURL) {
    modelOptions.configuration = { baseURL: resolved.baseURL };
  }
  const model = new ChatOpenAI(modelOptions);
  return {
    model,
    status: {
      active: true,
      provider: resolved.provider,
      model: resolved.model,
    },
  };
}
