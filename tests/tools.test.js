import test from "node:test";
import assert from "node:assert/strict";
import { validateStep, executeLocal, normalizeAllowed } from "../server/tools.js";
import { executeApproved, planRun } from "../server/engine.js";

test("reject unknown tool", () => assert.throws(() => validateStep({ tool: "send_email", args: {} }, ["send_email"])));
test("normalizeAllowed deduplicates and validates", () => {
  assert.deepEqual(normalizeAllowed(["summarize_text", "summarize_text", "draft_email"]), ["summarize_text", "draft_email"]);
  assert.throws(() => normalizeAllowed([]), /At least one allowed tool/);
  assert.throws(() => normalizeAllowed(["bad_tool"]), /Unknown tool/);
});
test("strict schema errors report field names", () => {
  assert.throws(
    () => validateStep({ tool: "draft_email", args: { recipient: "not-an-email", subject: "Hi", body: "Text" } }, ["draft_email"]),
    /recipient:/
  );
});
test("drafts never send", () => assert.equal(executeLocal("draft_email", { recipient: "test@example.com", subject: "Demo", body: "Hello" }).externalAction, false));
test("reject reversed event", () => assert.throws(() => executeLocal("draft_event", { title: "Demo", start: "2026-12-26T10:00:00Z", end: "2026-12-26T09:00:00Z" })));
test("reject whitespace-only fields", () => {
  assert.throws(() => validateStep({ tool: "draft_email", args: { recipient: "a@b.com", subject: "   ", body: "Hi" } }, ["draft_email"]));
  assert.throws(() => validateStep({ tool: "summarize_text", args: { text: "  \n\t  " } }, ["summarize_text"]));
});
test("trims leading and trailing whitespace", () => {
  const res = validateStep({ tool: "draft_email", args: { recipient: " test@example.com ", subject: " Hello ", body: " World " } }, ["draft_email"]);
  assert.equal(res.args.recipient, "test@example.com");
  assert.equal(res.args.subject, "Hello");
  assert.equal(res.args.body, "World");
});
test("approval is mandatory", async () => assert.rejects(executeApproved({ status: "pending" }, () => {})));
test("offline planner and approved tool run", async () => {
  const allowed = ["summarize_text"];
  const plan = await planRun("Summarize my sample text.", allowed);
  const result = await executeApproved({ status: "approved", allowed, plan }, executeLocal);
  assert.equal(result[0].tool, "summarize_text");
});
