import test from "node:test";
import assert from "node:assert/strict";
import { callPreviewTool } from "../server/mcp-client.js";

test("MCP stdio server executes summarize_text and returns parsed preview", async () => {
  const res = await callPreviewTool(
    "summarize_text",
    { text: "AgentFlow connects LangGraph planning to MCP preview tools." },
    { timeoutMs: 10000 }
  );
  assert.equal(res.mode, "extractive-preview");
  assert.equal(res.wordCount, 8);
  assert.equal(res.externalAction, false);
});

test("MCP stdio server rejects invalid tool arguments", async () => {
  await assert.rejects(
    callPreviewTool("draft_email", { recipient: "invalid", subject: "x", body: "y" }, { timeoutMs: 10000 })
  );
});
