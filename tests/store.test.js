import test from "node:test";
import assert from "node:assert/strict";
import { createMemoryStore, appendAudit } from "../server/store.js";

function sampleRun(overrides = {}) {
  return appendAudit(
    {
      id: "run-1",
      instruction: "Summarize sprint notes",
      allowed: ["summarize_text"],
      plan: [{ tool: "summarize_text", args: { text: "Summarize sprint notes" } }],
      status: "pending",
      createdAt: "2026-09-01T10:00:00.000Z",
      ...overrides,
    },
    "created",
    "Plan generated"
  );
}

test("memory store saves, claims once, and tracks audit events", async () => {
  const store = createMemoryStore();
  await store.save(sampleRun());
  const claimed = await store.claim("run-1");
  assert.equal(claimed.status, "running");
  assert.equal(claimed.audit.at(-1).action, "approved");
  assert.equal(await store.claim("run-1"), null);
});

test("memory store filters by status, search query, and pagination", async () => {
  const store = createMemoryStore();
  await store.save(sampleRun({ id: "a", status: "completed", instruction: "Alpha release summary", createdAt: "2026-09-01T10:00:00Z" }));
  await store.save(sampleRun({ id: "b", status: "pending", instruction: "Beta triage", createdAt: "2026-09-02T10:00:00Z" }));
  await store.save(sampleRun({ id: "c", status: "completed", instruction: "Gamma retrospective", createdAt: "2026-09-03T10:00:00Z" }));

  const completed = await store.list({ status: "completed" });
  assert.deepEqual(completed.map((r) => r.id), ["c", "a"]);

  const searched = await store.list({ q: "beta" });
  assert.deepEqual(searched.map((r) => r.id), ["b"]);

  const paged = await store.list({ limit: 1, offset: 1 });
  assert.deepEqual(paged.map((r) => r.id), ["b"]);
});

test("memory store supports edit, reject, retry, delete, and stats", async () => {
  const store = createMemoryStore();
  await store.save(sampleRun({ id: "r-edit" }));
  const edited = await store.updatePlan("r-edit", [{ tool: "summarize_text", args: { text: "Edited text" } }]);
  assert.equal(edited.plan[0].args.text, "Edited text");

  const rejected = await store.reject("r-edit", "Not needed");
  assert.equal(rejected.status, "rejected");
  assert.equal(rejected.rejectionReason, "Not needed");

  await store.save(sampleRun({ id: "r-fail", status: "failed", error: "timeout" }));
  const retried = await store.prepareRetry("r-fail");
  assert.equal(retried.status, "running");
  assert.equal(retried.retryCount, 1);
  assert.equal(retried.error, undefined);

  const runningDelete = await store.remove("r-fail");
  assert.deepEqual(runningDelete, { deleted: false, reason: "running" });

  const stats = await store.stats();
  assert.equal(stats.total, 2);
  assert.equal(stats.byStatus.rejected, 1);
  assert.equal(stats.byStatus.running, 1);

  const deleted = await store.remove("r-edit");
  assert.deepEqual(deleted, { deleted: true });
});
