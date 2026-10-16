import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../server/app.js";
import { createMemoryStore } from "../server/store.js";
import { executeLocal } from "../server/tools.js";

async function withServer(options, fn) {
  const store = createMemoryStore();
  const app = createApp({
    store,
    callTool: async (name, args) => executeLocal(name, args),
    staticDir: null,
    ...options,
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    await fn(baseUrl, store);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("health, tools, templates, and security headers respond cleanly", async () => {
  await withServer({}, async (base) => {
    const healthRes = await fetch(`${base}/api/health`);
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get("x-content-type-options"), "nosniff");
    assert.equal(healthRes.headers.get("x-frame-options"), "DENY");
    assert.ok(healthRes.headers.get("x-request-id"));
    const health = await healthRes.json();
    assert.equal(health.status, "ok");
    assert.equal(health.storeMode, "memory");
    assert.equal(health.plannerMode, "offline");

    const tools = await (await fetch(`${base}/api/tools`)).json();
    assert.ok(Array.isArray(tools) && tools.length >= 6);
    const names = await (await fetch(`${base}/api/tools?format=names`)).json();
    assert.ok(names.includes("draft_note"));

    const templates = await (await fetch(`${base}/api/templates`)).json();
    assert.ok(templates.length >= 4);
  });
});

test("full run lifecycle: create, edit, approve, duplicate, export, delete", async () => {
  await withServer({}, async (base) => {
    const createRes = await fetch(`${base}/api/runs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ instruction: "Summarize our kickoff meeting.", allowed: ["summarize_text"] }),
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.status, "pending");

    const editRes = await fetch(`${base}/api/runs/${created.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ plan: [{ tool: "summarize_text", args: { text: "Updated kickoff summary text." } }] }),
    });
    assert.equal(editRes.status, 200);
    const edited = await editRes.json();
    assert.equal(edited.plan[0].args.text, "Updated kickoff summary text.");

    const approveRes = await fetch(`${base}/api/runs/${created.id}/approve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ confirm: true }),
    });
    assert.equal(approveRes.status, 200);
    const completed = await approveRes.json();
    assert.equal(completed.status, "completed");
    assert.equal(completed.results[0].status, "completed");

    const mdRes = await fetch(`${base}/api/runs/${created.id}/export?format=markdown`);
    assert.equal(mdRes.status, 200);
    assert.match(await mdRes.text(), /Updated kickoff summary text/);

    const dupRes = await fetch(`${base}/api/runs/${created.id}/duplicate`, { method: "POST" });
    assert.equal(dupRes.status, 201);
    const dup = await dupRes.json();
    assert.equal(dup.status, "pending");
    assert.equal(dup.duplicatedFrom, created.id);

    const rejectRes = await fetch(`${base}/api/runs/${dup.id}/reject`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason: "Duplicate not needed" }),
    });
    assert.equal(rejectRes.status, 200);
    assert.equal((await rejectRes.json()).status, "rejected");

    const stats = await (await fetch(`${base}/api/stats`)).json();
    assert.equal(stats.total, 2);
    assert.equal(stats.byStatus.completed, 1);
    assert.equal(stats.byStatus.rejected, 1);

    const delRes = await fetch(`${base}/api/runs/${dup.id}`, { method: "DELETE" });
    assert.equal(delRes.status, 200);
  });
});

test("retry executes failed run and recovers", async () => {
  let attempt = 0;
  await withServer({
    callTool: async (name, args) => {
      attempt++;
      if (attempt === 1) throw new Error("Transient failure");
      return executeLocal(name, args);
    },
  }, async (base) => {
    const run = await (await fetch(`${base}/api/runs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ instruction: "Summarize retry test", allowed: ["summarize_text"] }),
    })).json();

    const failed = await (await fetch(`${base}/api/runs/${run.id}/approve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ confirm: true }),
    })).json();
    assert.equal(failed.status, "failed");

    const retried = await (await fetch(`${base}/api/runs/${run.id}/retry`, { method: "POST" })).json();
    assert.equal(retried.status, "completed");
    assert.equal(retried.retryCount, 1);
  });
});

test("returns 400 on malformed JSON and 404 on unknown API route", async () => {
  await withServer({}, async (base) => {
    const badJson = await fetch(`${base}/api/runs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad",
    });
    assert.equal(badJson.status, 400);
    assert.equal((await badJson.json()).code, "INVALID_JSON");

    const missing = await fetch(`${base}/api/does-not-exist`);
    assert.equal(missing.status, 404);
  });
});
