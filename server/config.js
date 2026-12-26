function parsePositiveInt(raw, fallback, name, { min = 1, max = 3600000 } = {}) {
  if (raw === undefined || raw === null || raw === "") return fallback;
  const num = Number(raw);
  if (!Number.isInteger(num) || num < min || num > max) {
    throw new Error(`Invalid ${name}: expected integer between ${min} and ${max}`);
  }
  return num;
}

export function loadConfig(env = process.env) {
  const host = (env.HOST || "127.0.0.1").trim();
  if (!host) throw new Error("Invalid HOST: cannot be empty");

  const port = parsePositiveInt(env.PORT, 3001, "PORT", { min: 0, max: 65535 });
  const bodyLimit = (env.BODY_LIMIT || "64kb").trim();
  const openaiApiKey = (env.OPENAI_API_KEY || "").trim() || null;
  const llmModel = (env.LLM_MODEL || "gpt-4o-mini").trim();
  const llmTimeoutMs = parsePositiveInt(env.LLM_TIMEOUT_MS, 30000, "LLM_TIMEOUT_MS", { min: 1000, max: 120000 });
  const mongoUri = (env.MONGODB_URI || "").trim() || null;
  const mongoDb = (env.MONGODB_DB || "agentflow").trim();
  const mcpTimeoutMs = parsePositiveInt(env.MCP_TIMEOUT_MS, 10000, "MCP_TIMEOUT_MS", { min: 500, max: 60000 });
  const rateLimitMax = parsePositiveInt(env.RATE_LIMIT_MAX, 120, "RATE_LIMIT_MAX", { min: 1, max: 10000 });
  const rateLimitWindowMs = parsePositiveInt(env.RATE_LIMIT_WINDOW_MS, 60000, "RATE_LIMIT_WINDOW_MS", { min: 1000, max: 3600000 });
  const trustProxy = String(env.TRUST_PROXY || "").trim().toLowerCase() === "true" || env.TRUST_PROXY === "1";

  return Object.freeze({
    host,
    port,
    bodyLimit,
    openaiApiKey,
    llmModel,
    llmTimeoutMs,
    mongoUri,
    mongoDb,
    mcpTimeoutMs,
    rateLimitMax,
    rateLimitWindowMs,
    trustProxy,
  });
}
