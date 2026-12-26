import test from "node:test";
import assert from "node:assert/strict";
import { validateStep, executeLocal, normalizeAllowed, toolCatalog, TOOL_NAMES, getToolMetadata } from "../server/tools.js";
import { executeApproved, planRun } from "../server/engine.js";

test("toolCatalog matches TOOL_NAMES with preview metadata", () => {
  assert.deepEqual(toolCatalog.map((t) => t.name).sort(), [...TOOL_NAMES].sort());
  assert.equal(getToolMetadata("draft_note").category, "notes");
  assert.equal(getToolMetadata("unknown"), null);
  assert.ok(toolCatalog.filter((t) => ["send_email", "create_event"].includes(t.name)).every((t) => t.externalAction === true));
  assert.ok(toolCatalog.filter((t) => !["send_email", "create_event"].includes(t.name)).every((t) => t.externalAction === false));
});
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
test("summarize_text returns word, sentence, and reading time metadata", () => {
  const out = executeLocal("summarize_text", { text: "First sentence here. Second sentence follows quickly!" });
  assert.equal(out.wordCount, 7);
  assert.equal(out.sentenceCount, 2);
  assert.equal(out.truncated, false);
  assert.equal(out.externalAction, false);
  assert.ok(out.readingTimeSeconds >= 1);
});
test("summarize_text truncates on sentence boundary when over 60 words", () => {
  const longText = [
    "This is a clear opening sentence with ten total words.",
    Array(65).fill("extra").join(" ") + ".",
  ].join(" ");
  const out = executeLocal("summarize_text", { text: longText });
  assert.equal(out.truncated, true);
  assert.equal(out.summary, "This is a clear opening sentence with ten total words.");
});
test("draft_event includes duration metadata", () => {
  const out = executeLocal("draft_event", {
    title: "Design review",
    start: "2026-07-10T10:00:00Z",
    end: "2026-07-10T11:30:00Z",
  });
  assert.equal(out.durationMinutes, 90);
  assert.equal(out.durationLabel, "1h 30m");
  assert.equal(out.sameDay, true);
  assert.equal(out.externalAction, false);
});
test("draft_note normalizes tags and counts words", () => {
  const out = executeLocal("draft_note", {
    title: "Sprint notes",
    content: "Capture key takeaways from review.",
    tags: ["Sprint", "sprint", "Notes"],
  });
  assert.deepEqual(out.draft.tags, ["sprint", "notes"]);
  assert.equal(out.wordCount, 5);
  assert.equal(out.externalAction, false);
});
test("extract_action_items pulls checklist and verb lines", () => {
  const out = executeLocal("extract_action_items", {
    text: "Great chat today.\n- [ ] Review API PR\nTODO: Share release notes\nWeather was sunny.",
  });
  assert.deepEqual(out.items, ["Review API PR", "Share release notes"]);
  assert.equal(out.count, 2);
  assert.equal(out.externalAction, false);
});
test("classify_priority detects urgent, high, medium, and low signals", () => {
  assert.equal(executeLocal("classify_priority", { text: "Critical outage in prod ASAP" }).level, "urgent");
  assert.equal(executeLocal("classify_priority", { text: "Important deadline tomorrow" }).level, "high");
  assert.equal(executeLocal("classify_priority", { text: "Update docs page" }).level, "medium");
  assert.equal(executeLocal("classify_priority", { text: "Optional backlog cleanup later" }).level, "low");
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
