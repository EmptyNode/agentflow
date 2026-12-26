import { MongoClient } from "mongodb";
import { loadConfig } from "./config.js";
import { createMemoryStore, createMongoStore } from "./store.js";
import { createApp } from "./app.js";

const config = loadConfig();

let store;
if (config.mongoUri) {
  const client = await new MongoClient(config.mongoUri).connect();
  store = await createMongoStore(client, config.mongoDb);
} else {
  store = createMemoryStore();
}

let model = null;
if (config.openaiApiKey) {
  const { ChatOpenAI } = await import("@langchain/openai");
  model = new ChatOpenAI({
    model: config.llmModel,
    temperature: 0,
    timeout: config.llmTimeoutMs,
  });
}

const app = createApp({
  store,
  model,
  bodyLimit: config.bodyLimit,
  mcpTimeoutMs: config.mcpTimeoutMs,
  rateLimitMax: config.rateLimitMax,
  rateLimitWindowMs: config.rateLimitWindowMs,
  trustProxy: config.trustProxy,
});

const server = app.listen(config.port, config.host, () => {
  console.log(
    `AgentFlow API listening on http://${config.host}:${config.port} (store=${store.mode}, planner=${model ? "llm" : "offline"})`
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
