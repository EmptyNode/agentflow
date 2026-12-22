import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../server/app.js";
import { createMemoryStore } from "../server/store.js";
import { executeLocal, validateStep } from "../server/tools.js";

test("rejects approval without explicit confirm flag", async () => {
  const store = createMemoryStore();
  const app = createApp({ store, callTool: async (n, a) => executeLocal(n, a), staticDir: null });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const run = await (await fetch(`${base}/api/runs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ instruction: "Summarize test", allowed: ["summarize_text"] }),
    })).json();

    const res = await fetch(`${base}/api/runs/${run.id}/approve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ confirm: false }),
    });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).code, "CONFIRM_REQUIRED");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("rejects editing a completed run or deleting a missing run", async () => {
  const store = createMemoryStore();
  const app = createApp({ store, callTool: async (n, a) => executeLocal(n, a), staticDir: null });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const run = await (await fetch(`${base}/api/runs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ instruction: "Summarize test", allowed: ["summarize_text"] }),
    })).json();

    await fetch(`${base}/api/runs/${run.id}/approve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ confirm: true }),
    });

    const editAfter = await fetch(`${base}/api/runs/${run.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ plan: [{ tool: "summarize_text", args: { text: "nope" } }] }),
    });
    assert.equal(editAfter.status, 409);

    const delMissing = await fetch(`${base}/api/runs/does-not-exist`, { method: "DELETE" });
    assert.equal(delMissing.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("strict schemas reject unexpected extra keys", () => {
  assert.throws(
    () => validateStep({ tool: "draft_note", args: { title: "Note", content: "Body", extra: true } }, ["draft_note"]),
    /Unrecognized key/i
  );
});
