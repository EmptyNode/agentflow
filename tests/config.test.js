import test from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../server/config.js";

test("loadConfig returns safe defaults when env is empty", () => {
  const cfg = loadConfig({});
  assert.equal(cfg.host, "127.0.0.1");
  assert.equal(cfg.port, 3001);
  assert.equal(cfg.openaiApiKey, null);
  assert.equal(cfg.llmModel, null);
  assert.equal(cfg.llmProvider, "auto");
  assert.equal(cfg.requireAuth, true);
  assert.equal(cfg.mongoUri, null);
  assert.equal(cfg.mongoDb, "agentflow");
  assert.equal(cfg.mcpTimeoutMs, 10000);
  assert.equal(Object.isFrozen(cfg), true);
});

test("loadConfig parses custom valid environment values", () => {
  const cfg = loadConfig({
    PORT: "4500",
    HOST: " localhost ",
    OPENAI_API_KEY: " sk-test ",
    LLM_MODEL: "gpt-4.1-mini",
    LLM_TIMEOUT_MS: "15000",
    MONGODB_URI: "mongodb://127.0.0.1:27017",
    MONGODB_DB: "agentflow_dev",
    MCP_TIMEOUT_MS: "5000",
    RATE_LIMIT_MAX: "60",
    RATE_LIMIT_WINDOW_MS: "30000",
  });
  assert.equal(cfg.port, 4500);
  assert.equal(cfg.host, "localhost");
  assert.equal(cfg.openaiApiKey, "sk-test");
  assert.equal(cfg.llmModel, "gpt-4.1-mini");
  assert.equal(cfg.llmTimeoutMs, 15000);
  assert.equal(cfg.mongoDb, "agentflow_dev");
  assert.equal(cfg.mcpTimeoutMs, 5000);
  assert.equal(cfg.rateLimitMax, 60);
  assert.equal(cfg.rateLimitWindowMs, 30000);
});

test("loadConfig rejects out-of-range port or timeout", () => {
  assert.throws(() => loadConfig({ PORT: "70000" }), /Invalid PORT/);
  assert.throws(() => loadConfig({ PORT: "abc" }), /Invalid PORT/);
  assert.throws(() => loadConfig({ MCP_TIMEOUT_MS: "10" }), /Invalid MCP_TIMEOUT_MS/);
});
