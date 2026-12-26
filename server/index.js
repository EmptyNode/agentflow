import { MongoClient } from "mongodb";
import { loadConfig } from "./config.js";
import { createMemoryStore, createMongoStore } from "./store.js";
import { createApp } from "./app.js";
import { createLlmModel } from "./integrations/llm.js";
import { getEmailStatus, sendEmail } from "./integrations/email.js";
import { getCalendarStatus, createGoogleCalendarEvent } from "./integrations/calendar.js";

const config = loadConfig();

if (config.sessionSecretEphemeral) {
  console.warn("WARNING: SESSION_SECRET is not set. Using an ephemeral secret; sessions will reset on restart.");
}

let store;
if (config.mongoUri) {
  const client = await new MongoClient(config.mongoUri).connect();
  store = await createMongoStore(client, config.mongoDb);
} else {
  store = createMemoryStore();
}

const { model, status: llmStatus } = await createLlmModel(config);
const emailStatus = getEmailStatus(config);
const calendarStatus = getCalendarStatus(config);

async function executeAction(tool, args) {
  if (tool === "send_email") return sendEmail(args, config);
  if (tool === "create_event") return createGoogleCalendarEvent(args, config);
  throw new Error(`Unsupported external action tool: ${tool}`);
}

const app = createApp({
  store,
  model,
  llmStatus,
  emailStatus,
  calendarStatus,
  executeAction,
  sessionSecret: config.sessionSecret,
  sessionTtlSeconds: config.sessionTtlSeconds,
  cookieSecure: config.cookieSecure,
  requireAuth: config.requireAuth,
  bodyLimit: config.bodyLimit,
  mcpTimeoutMs: config.mcpTimeoutMs,
  rateLimitMax: config.rateLimitMax,
  rateLimitWindowMs: config.rateLimitWindowMs,
  trustProxy: config.trustProxy,
});

const server = app.listen(config.port, config.host, () => {
  console.log(
    `AgentFlow listening on http://${config.host}:${config.port} ` +
    `(store=${store.mode}, llm=${llmStatus.provider}, email=${emailStatus.provider}, calendar=${calendarStatus.provider}, auth=${config.requireAuth ? "on" : "off"})`
  );
});

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\nReceived ${signal}, shutting down AgentFlow...`);
  server.close(async () => {
    try {
      await store.close();
      process.exit(0);
    } catch {
      process.exit(1);
    }
  });
  setTimeout(() => process.exit(1), 5000).unref();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
