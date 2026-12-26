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

async function registerUser(base, name, email, password = "password123") {
  const res = await fetch(`${base}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, email, password }),
  });
  assert.equal(res.status, 201);
  const cookie = res.headers.get("set-cookie").split(";")[0];
  return { user: (await res.json()).user, cookie };
}

test("health, integrations, tools, templates, and security headers respond cleanly", async () => {
  await withServer({}, async (base) => {
    const healthRes = await fetch(`${base}/api/health`);
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get("x-content-type-options"), "nosniff");
    assert.equal(healthRes.headers.get("x-frame-options"), "DENY");
    assert.ok(healthRes.headers.get("x-request-id"));
    const health = await healthRes.json();
    assert.equal(health.status, "ok");
    assert.equal(health.authRequired, true);
    assert.equal(health.integrations.database.provider, "memory");

    const tools = await (await fetch(`${base}/api/tools`)).json();
    assert.ok(tools.some((t) => t.name === "send_email"));
    assert.ok(tools.some((t) => t.name === "create_event"));

    const templates = await (await fetch(`${base}/api/templates`)).json();
    assert.ok(templates.length >= 4);
  });
});

test("enforces auth and strict per-user isolation across run routes", async () => {
  await withServer({}, async (base) => {
    assert.equal((await fetch(`${base}/api/runs`)).status, 401);

    const alice = await registerUser(base, "Alice", "alice@example.com");
    const bob = await registerUser(base, "Bob", "bob@example.com");

    const dup = await fetch(`${base}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Alice2", email: "alice@example.com", password: "password123" }),
    });
    assert.equal(dup.status, 409);

    const badLogin = await fetch(`${base}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "alice@example.com", password: "wrong" }),
    });
    assert.equal(badLogin.status, 401);

    const created = await (await fetch(`${base}/api/runs`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: alice.cookie },
      body: JSON.stringify({ instruction: "Summarize Alice private note.", allowed: ["summarize_text"] }),
    })).json();

    const bobRuns = await (await fetch(`${base}/api/runs`, { headers: { Cookie: bob.cookie } })).json();
    assert.equal(bobRuns.length, 0);
    assert.equal((await fetch(`${base}/api/runs/${created.id}`, { headers: { Cookie: bob.cookie } })).status, 404);
    assert.equal((await fetch(`${base}/api/runs/${created.id}`, { method: "DELETE", headers: { Cookie: bob.cookie } })).status, 404);
    assert.equal(
      (await fetch(`${base}/api/runs/${created.id}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: bob.cookie },
        body: JSON.stringify({ confirm: true }),
      })).status,
      409
    );
  });
});

test("full run lifecycle including real email/event executor and .ics download", async () => {
  const executed = [];
  await withServer({
    emailStatus: { active: true, provider: "resend", from: "bot@example.com" },
    calendarStatus: { active: true, provider: "google_oauth_token", calendarId: "primary", icsAvailable: true },
    executeAction: async (tool, args) => {
      executed.push({ tool, args });
      if (tool === "send_email") return { sent: true, externalAction: true, provider: "resend", messageId: "m1", recipient: args.recipient, subject: args.subject };
      return { created: true, externalAction: true, provider: "google_calendar", eventId: "e1", title: args.title, start: args.start, end: args.end };
    },
  }, async (base) => {
    const { cookie } = await registerUser(base, "Owner", "owner@example.com");
    const headers = { "Content-Type": "application/json", Cookie: cookie };

    const createRes = await fetch(`${base}/api/runs`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        instruction: "Send email to team@example.com and schedule a meeting sync",
        allowed: ["send_email", "create_event"],
      }),
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();

    const icsRes = await fetch(`${base}/api/runs/${created.id}/calendar.ics`, { headers: { Cookie: cookie } });
    assert.equal(icsRes.status, 200);
    assert.match(await icsRes.text(), /BEGIN:VCALENDAR/);

    const approveRes = await fetch(`${base}/api/runs/${created.id}/approve`, {
      method: "POST",
      headers,
      body: JSON.stringify({ confirm: true }),
    });
    assert.equal(approveRes.status, 200);
    const completed = await approveRes.json();
    assert.equal(completed.status, "completed");
    assert.equal(executed.length, 2);
    assert.equal(completed.results[0].result.externalAction, true);

    const dupRes = await fetch(`${base}/api/runs/${created.id}/duplicate`, { method: "POST", headers });
    assert.equal(dupRes.status, 201);
    const dup = await dupRes.json();

    const rejectRes = await fetch(`${base}/api/runs/${dup.id}/reject`, {
      method: "POST",
      headers,
      body: JSON.stringify({ reason: "Already sent" }),
    });
    assert.equal(rejectRes.status, 200);
    assert.equal((await rejectRes.json()).status, "rejected");

    const delRes = await fetch(`${base}/api/runs/${dup.id}`, { method: "DELETE", headers });
    assert.equal(delRes.status, 200);
  });
});

test("returns 400 on malformed JSON and 404 on unknown API route", async () => {
  await withServer({}, async (base) => {
    const { cookie } = await registerUser(base, "Dev", "dev@example.com");
    const badJson = await fetch(`${base}/api/runs`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: "{bad",
    });
    assert.equal(badJson.status, 400);
    assert.equal((await badJson.json()).code, "INVALID_JSON");

    const missing = await fetch(`${base}/api/does-not-exist`);
    assert.equal(missing.status, 404);
  });
});
