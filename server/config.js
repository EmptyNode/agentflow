import { randomBytes } from "node:crypto";

function parsePositiveInt(raw, fallback, name, { min = 1, max = 3600000 } = {}) {
  if (raw === undefined || raw === null || raw === "") return fallback;
  const num = Number(raw);
  if (!Number.isInteger(num) || num < min || num > max) {
    throw new Error(`Invalid ${name}: expected integer between ${min} and ${max}`);
  }
  return num;
}

function parseBool(raw, fallback = false) {
  if (raw === undefined || raw === null || raw === "") return fallback;
  const norm = String(raw).trim().toLowerCase();
  if (norm === "true" || norm === "1" || norm === "yes") return true;
  if (norm === "false" || norm === "0" || norm === "no") return false;
  return fallback;
}

function optStr(raw) {
  const val = String(raw || "").trim();
  return val || null;
}

export function loadConfig(env = process.env) {
  const host = (env.HOST || "127.0.0.1").trim();
  if (!host) throw new Error("Invalid HOST: cannot be empty");

  const nodeEnv = (env.NODE_ENV || "development").trim();
  const isProd = nodeEnv === "production";
  const port = parsePositiveInt(env.PORT, 3001, "PORT", { min: 0, max: 65535 });
  const bodyLimit = (env.BODY_LIMIT || "64kb").trim();

  // Session & auth
  const explicitSecret = optStr(env.SESSION_SECRET);
  const sessionSecret = explicitSecret || randomBytes(32).toString("hex");
  const sessionSecretEphemeral = !explicitSecret;
  const sessionTtlSeconds = parsePositiveInt(env.SESSION_TTL_SECONDS, 604800, "SESSION_TTL_SECONDS", { min: 300, max: 2592000 });
  const cookieSecure = parseBool(env.COOKIE_SECURE, isProd);
  const requireAuth = parseBool(env.REQUIRE_AUTH, true);

  // LLM providers (OpenAI, Gemini, OpenRouter)
  const llmProvider = (env.LLM_PROVIDER || "auto").trim().toLowerCase();
  if (!["auto", "openai", "gemini", "openrouter"].includes(llmProvider)) {
    throw new Error("Invalid LLM_PROVIDER: expected auto, openai, gemini, or openrouter");
  }
  const openaiApiKey = optStr(env.OPENAI_API_KEY);
  const geminiApiKey = optStr(env.GEMINI_API_KEY);
  const openrouterApiKey = optStr(env.OPENROUTER_API_KEY);
  const llmModel = optStr(env.LLM_MODEL);
  const llmBaseUrl = optStr(env.LLM_BASE_URL);
  const llmTimeoutMs = parsePositiveInt(env.LLM_TIMEOUT_MS, 30000, "LLM_TIMEOUT_MS", { min: 1000, max: 120000 });

  // MongoDB
  const mongoUri = optStr(env.MONGODB_URI);
  const mongoDb = (env.MONGODB_DB || "agentflow").trim();

  // Email delivery (Resend or SMTP)
  const resendApiKey = optStr(env.RESEND_API_KEY);
  const resendFrom = optStr(env.RESEND_FROM);
  const smtpHost = optStr(env.SMTP_HOST);
  const smtpPort = parsePositiveInt(env.SMTP_PORT, 587, "SMTP_PORT", { min: 1, max: 65535 });
  const smtpSecure = parseBool(env.SMTP_SECURE, smtpPort === 465);
  const smtpUser = optStr(env.SMTP_USER);
  const smtpPass = optStr(env.SMTP_PASS);
  const smtpFrom = optStr(env.SMTP_FROM) || smtpUser;

  // Google Calendar
  const googleCalendarId = optStr(env.GOOGLE_CALENDAR_ID) || "primary";
  const googleServiceAccountJson = optStr(env.GOOGLE_SERVICE_ACCOUNT_JSON);
  const googleAccessToken = optStr(env.GOOGLE_CALENDAR_ACCESS_TOKEN);
  const googleTimeZone = optStr(env.GOOGLE_CALENDAR_TIMEZONE) || "UTC";

  // Server limits
  const mcpTimeoutMs = parsePositiveInt(env.MCP_TIMEOUT_MS, 10000, "MCP_TIMEOUT_MS", { min: 500, max: 60000 });
  const rateLimitMax = parsePositiveInt(env.RATE_LIMIT_MAX, 120, "RATE_LIMIT_MAX", { min: 1, max: 10000 });
  const rateLimitWindowMs = parsePositiveInt(env.RATE_LIMIT_WINDOW_MS, 60000, "RATE_LIMIT_WINDOW_MS", { min: 1000, max: 3600000 });
  const trustProxy = parseBool(env.TRUST_PROXY, false);

  return Object.freeze({
    nodeEnv,
    isProd,
    host,
    port,
    bodyLimit,
    sessionSecret,
    sessionSecretEphemeral,
    sessionTtlSeconds,
    cookieSecure,
    requireAuth,
    llmProvider,
    openaiApiKey,
    geminiApiKey,
    openrouterApiKey,
    llmModel,
    llmBaseUrl,
    llmTimeoutMs,
    mongoUri,
    mongoDb,
    resendApiKey,
    resendFrom,
    smtpHost,
    smtpPort,
    smtpSecure,
    smtpUser,
    smtpPass,
    smtpFrom,
    googleCalendarId,
    googleServiceAccountJson,
    googleAccessToken,
    googleTimeZone,
    mcpTimeoutMs,
    rateLimitMax,
    rateLimitWindowMs,
    trustProxy,
  });
}
