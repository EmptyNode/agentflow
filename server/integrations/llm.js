const PROVIDER_DEFAULTS = Object.freeze({
  openai: {
    model: "gpt-4o-mini",
    baseURL: null,
  },
  gemini: {
    model: "gemini-3.5-flash-lite",
    baseURL: "https://generativelanguage.googleapis.com/v1beta",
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

function extractGeminiError(rawText, status) {
  try {
    const parsed = JSON.parse(rawText);
    const errObj = Array.isArray(parsed) ? parsed[0]?.error : parsed?.error;
    if (errObj?.message) {
      return `Gemini API error (${status}): ${errObj.message}`;
    }
  } catch {
    // fall through to raw snippet
  }
  const snippet = String(rawText || "").trim().slice(0, 300);
  return snippet ? `Gemini API error (${status}): ${snippet}` : `Gemini API error (${status})`;
}

export function createGeminiModel(resolved, deps = {}) {
  const fetchImpl = deps.fetch || globalThis.fetch;
  const base = (resolved.baseURL || PROVIDER_DEFAULTS.gemini.baseURL).replace(/\/+$/, "").replace(/\/openai$/, "");
  const modelName = encodeURIComponent(resolved.model);
  const endpoint = `${base}/models/${modelName}:generateContent`;

  return {
    async invoke(messages) {
      let systemText = "";
      const contents = [];

      for (const msg of messages || []) {
        const [role, text] = Array.isArray(msg) ? msg : [msg?.role, msg?.content];
        const str = typeof text === "string" ? text : String(text ?? "");
        if (role === "system") {
          systemText = systemText ? `${systemText}\n${str}` : str;
        } else {
          contents.push({
            role: role === "assistant" || role === "ai" ? "model" : "user",
            parts: [{ text: str }],
          });
        }
      }

      const payload = {
        contents,
        generationConfig: {
          temperature: 0,
          responseMimeType: "application/json",
        },
      };
      if (systemText) {
        payload.system_instruction = { parts: [{ text: systemText }] };
      }

      const res = await fetchImpl(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": resolved.apiKey,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(resolved.timeoutMs || 30000),
      });

      const rawText = await res.text();
      if (!res.ok) {
        throw new Error(extractGeminiError(rawText, res.status));
      }

      let data;
      try {
        data = JSON.parse(rawText);
      } catch {
        throw new Error("Gemini API returned invalid JSON envelope");
      }

      const parts = data?.candidates?.[0]?.content?.parts || [];
      const text = parts.map((p) => p?.text || "").join("\n").trim();
      if (!text) {
        const reason = data?.candidates?.[0]?.finishReason || data?.promptFeedback?.blockReason || "empty";
        throw new Error(`Gemini returned no text output (${reason})`);
      }
      return { content: text };
    },
  };
}

export async function createLlmModel(config = {}) {
  const resolved = resolveLlmConfig(config);
  if (!resolved.active) return { model: null, status: { active: false, provider: "offline", model: null } };

  if (resolved.provider === "gemini") {
    return {
      model: createGeminiModel(resolved),
      status: {
        active: true,
        provider: resolved.provider,
        model: resolved.model,
      },
    };
  }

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
