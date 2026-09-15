import test from "node:test";
import assert from "node:assert/strict";
import { formatRunJson, formatRunMarkdown } from "../server/exporter.js";

const run = {
  id: "exp-1",
  status: "completed",
  plannerMode: "offline",
  createdAt: "2026-09-10T12:00:00.000Z",
  allowed: ["summarize_text"],
  instruction: "Summarize quarterly goals",
  plan: [{ tool: "summarize_text", args: { text: "Summarize quarterly goals" } }],
  results: [{ stepIndex: 0, tool: "summarize_text", status: "completed", durationMs: 12, result: { summary: "Summarize quarterly goals" } }],
  audit: [{ action: "created", at: "2026-09-10T12:00:00.000Z", detail: "Plan generated" }],
};

test("formatRunJson wraps run with schemaVersion metadata", () => {
  const parsed = JSON.parse(formatRunJson(run));
  assert.equal(parsed.schemaVersion, 1);
  assert.equal(parsed.run.id, "exp-1");
  assert.ok(parsed.exportedAt);
});

test("formatRunMarkdown renders instruction, plan, results, and audit sections", () => {
  const md = formatRunMarkdown(run);
  assert.match(md, /# AgentFlow Run `exp-1`/);
  assert.match(md, /## Instruction/);
  assert.match(md, /## Plan/);
  assert.match(md, /## Preview Results/);
  assert.match(md, /12ms/);
  assert.match(md, /## Audit Trail/);
});
