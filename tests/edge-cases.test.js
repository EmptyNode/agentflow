import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../server/app.js";
import { createMemoryStore } from "../server/store.js";
import { executeLocal, validateStep } from "../server/tools.js";

async function authedHeaders(base) {
  const res = await fetch(`${base}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Edge", email: "edge@example.com", password: "password123" }),
  });
  const cookie = res.headers.get("set-cookie").split(";")[0];
  return { "Content-Type": "application/json", Cookie: cookie };
}

test("rejects approval without explicit confirm flag", async () => {
  const store = createMemoryStore();
  const app = createApp({ store, callTool: async (n, a) => executeLocal(n, a), staticDir: null });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const headers = await authedHeaders(base);
    const run = await (await fetch(`${base}/api/runs`, {
      method: "POST",
      headers,
      body: JSON.stringify({ instruction: "Summarize test", allowed: ["summarize_text"] }),
    })).json();

    const res = await fetch(`${base}/api/runs/${run.id}/approve`, {
      method: "POST",
      headers,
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
    const headers = await authedHeaders(base);
    const run = await (await fetch(`${base}/api/runs`, {
      method: "POST",
      headers,
      body: JSON.stringify({ instruction: "Summarize test", allowed: ["summarize_text"] }),
    })).json();

    await fetch(`${base}/api/runs/${run.id}/approve`, {
      method: "POST",
      headers,
      body: JSON.stringify({ confirm: true }),
    });

    const editAfter = await fetch(`${base}/api/runs/${run.id}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ plan: [{ tool: "summarize_text", args: { text: "nope" } }] }),
    });
    assert.equal(editAfter.status, 409);

    const delMissing = await fetch(`${base}/api/runs/does-not-exist`, { method: "DELETE", headers });
    assert.equal(delMissing.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("strict schemas reject unexpected extra keys and block send_email in executeLocal", () => {
  assert.throws(
    () => validateStep({ tool: "draft_note", args: { title: "Note", content: "Body", extra: true } }, ["draft_note"]),
    /Unrecognized key/i
  );
  assert.throws(
    () => executeLocal("send_email", { recipient: "a@b.com", subject: "Hi", body: "Hello" }),
    /real external action/i
  );
});
