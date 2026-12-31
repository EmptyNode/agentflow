import test from "node:test";
import assert from "node:assert/strict";
import { planRun, executeApproved, buildOfflinePlan, validatePlan } from "../server/engine.js";
import { executeLocal } from "../server/tools.js";

test("offline planner selects draft_email when email tool is allowed", async () => {
  const plan = await planRun("Send an email to alex@example.com about launch readiness", ["draft_email"]);
  assert.equal(plan.length, 1);
  assert.equal(plan[0].tool, "draft_email");
  assert.equal(plan[0].args.recipient, "alex@example.com");
});

test("offline planner supports multi-step plans up to 3 steps", async () => {
  const plan = await planRun(
    "Urgent outage! Schedule a sync call, send mail to ops@example.com, and summarize the issue.",
    ["classify_priority", "draft_event", "draft_email", "summarize_text"]
  );
  assert.equal(plan.length, 3);
});

test("offline planner falls back to first allowed tool without crashing", () => {
  const raw = buildOfflinePlan("Hello world", ["draft_note"]);
  assert.equal(raw.steps.length, 1);
  assert.equal(raw.steps[0].tool, "draft_note");
});

test("planner handles mock LLM structured output", async () => {
  const mockModel = {
    withStructuredOutput: () => ({
      invoke: async () => ({
        steps: [
          { tool: "classify_priority", argsJson: JSON.stringify({ text: "ASAP outage fix" }) },
        ],
      }),
    }),
  };
  const plan = await planRun("Triage this", ["classify_priority"], mockModel);
  assert.equal(plan[0].tool, "classify_priority");
});

test("planner supports universal model.invoke returning markdown-fenced JSON", async () => {
  const mockModel = {
    invoke: async () => ({
      content: '```json\n{"steps":[{"tool":"summarize_text","args":{"text":"Hello from Gemini."}}]}\n```',
    }),
  };
  const plan = await planRun("Summarize", ["summarize_text"], mockModel);
  assert.equal(plan.length, 1);
  assert.equal(plan[0].tool, "summarize_text");
  assert.equal(plan[0].args.text, "Hello from Gemini.");
});

test("planner handles array content blocks and argsJson format from invoke", async () => {
  const mockModel = {
    invoke: async () => ({
      content: [{ type: "text", text: '{"steps":[{"tool":"classify_priority","argsJson":"{\\"text\\":\\"Urgent outage\\"}"}]}' }],
    }),
  };
  const plan = await planRun("Check priority", ["classify_priority"], mockModel);
  assert.equal(plan[0].tool, "classify_priority");
  assert.equal(plan[0].args.text, "Urgent outage");
});

test("planner rejects malformed LLM argsJson with clear message", async () => {
  const mockModel = {
    withStructuredOutput: () => ({
      invoke: async () => ({
        steps: [{ tool: "summarize_text", argsJson: "{not json" }],
      }),
    }),
  };
  await assert.rejects(
    planRun("Summarize", ["summarize_text"], mockModel),
    /malformed arguments JSON/
  );
});

test("validatePlan rejects empty or oversized plans", () => {
  assert.throws(() => validatePlan([], ["summarize_text"]), /between 1 and 3 steps/);
  assert.throws(
    () => validatePlan(
      Array(4).fill({ tool: "summarize_text", args: { text: "hi" } }),
      ["summarize_text"]
    ),
    /between 1 and 3 steps/
  );
});

test("executeApproved records timing and supports continueOnError", async () => {
  const run = {
    status: "approved",
    allowed: ["classify_priority", "summarize_text"],
    plan: [
      { tool: "classify_priority", args: { text: "urgent issue" } },
      { tool: "summarize_text", args: { text: "Some text to summarize." } },
    ],
  };

  let calls = 0;
  const results = await executeApproved(
    run,
    async (tool, args) => {
      calls++;
      if (calls === 1) throw new Error("boom");
      return executeLocal(tool, args);
    },
    { continueOnError: true }
  );

  assert.equal(results[0].status, "failed");
  assert.match(results[0].error, /boom/);
  assert.equal(results[1].status, "completed");
  assert.equal(typeof results[1].durationMs, "number");
});

test("executeApproved halts on error by default", async () => {
  const run = {
    status: "approved",
    allowed: ["summarize_text"],
    plan: [{ tool: "summarize_text", args: { text: "Hello" } }],
  };
  await assert.rejects(
    executeApproved(run, async () => { throw new Error("offline"); }),
    /Step 1 \(summarize_text\) failed: offline/
  );
});
