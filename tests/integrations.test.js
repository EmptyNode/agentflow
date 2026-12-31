import test from "node:test";
import assert from "node:assert/strict";
import { resolveLlmConfig, createGeminiModel } from "../server/integrations/llm.js";
import { getEmailStatus, sendEmail } from "../server/integrations/email.js";
import { buildIcsContent, getCalendarStatus, createGoogleCalendarEvent } from "../server/integrations/calendar.js";

test("resolveLlmConfig supports auto, openai, gemini, and openrouter", () => {
  assert.equal(resolveLlmConfig({}).provider, "offline");
  assert.equal(resolveLlmConfig({ geminiApiKey: "g-key" }).provider, "gemini");
  assert.equal(resolveLlmConfig({ openrouterApiKey: "or-key" }).provider, "openrouter");
  assert.equal(
    resolveLlmConfig({ llmProvider: "gemini", openaiApiKey: "o-key", geminiApiKey: "g-key" }).provider,
    "gemini"
  );
  assert.match(
    resolveLlmConfig({ geminiApiKey: "g-key" }).baseURL,
    /generativelanguage\.googleapis\.com\/v1beta$/
  );
});

test("createGeminiModel calls native generateContent and surfaces real error messages", async () => {
  let calledUrl = "";
  let sentBody = null;
  let sentKey = "";
  const okModel = createGeminiModel(
    { provider: "gemini", apiKey: "g-secret", model: "gemini-3.5-flash-lite", timeoutMs: 5000 },
    {
      fetch: async (url, init) => {
        calledUrl = url;
        sentKey = init.headers["x-goog-api-key"];
        sentBody = JSON.parse(init.body);
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({
            candidates: [{ content: { parts: [{ text: '{"steps":[{"tool":"summarize_text","args":{"text":"Hi"}}]}' }] } }],
          }),
        };
      },
    }
  );
  const res = await okModel.invoke([["system", "Return JSON"], ["human", "Summarize"]]);
  assert.match(calledUrl, /models\/gemini-3\.5-flash-lite:generateContent$/);
  assert.equal(sentKey, "g-secret");
  assert.equal(sentBody.generationConfig.responseMimeType, "application/json");
  assert.equal(sentBody.system_instruction.parts[0].text, "Return JSON");
  assert.match(res.content, /summarize_text/);

  const errModel = createGeminiModel(
    { provider: "gemini", apiKey: "bad", model: "gemini-3.5-flash-lite", timeoutMs: 5000 },
    {
      fetch: async () => ({
        ok: false,
        status: 400,
        text: async () => JSON.stringify([{ error: { code: 400, message: "API key not valid." } }]),
      }),
    }
  );
  await assert.rejects(() => errModel.invoke([["human", "test"]]), /API key not valid\./);
});

test("sendEmail sends through Resend API when configured", async () => {
  let captured = null;
  const mockFetch = async (url, init) => {
    captured = { url, body: JSON.parse(init.body), auth: init.headers.Authorization };
    return { ok: true, status: 200, json: async () => ({ id: "re_123" }) };
  };
  const cfg = { resendApiKey: "re_key", resendFrom: "noreply@example.com" };
  assert.equal(getEmailStatus(cfg).provider, "resend");
  const out = await sendEmail(
    { recipient: "user@example.com", subject: "Hello", body: "World" },
    cfg,
    { fetch: mockFetch }
  );
  assert.equal(out.sent, true);
  assert.equal(out.externalAction, true);
  assert.equal(out.messageId, "re_123");
  assert.equal(captured.url, "https://api.resend.com/emails");
  assert.equal(captured.auth, "Bearer re_key");
});

test("sendEmail sends through SMTP transport when configured", async () => {
  let sentPayload = null;
  const mockCreateTransport = () => ({
    sendMail: async (payload) => {
      sentPayload = payload;
      return { messageId: "<smtp-1@example.com>" };
    },
  });
  const cfg = {
    smtpHost: "smtp.example.com",
    smtpPort: 587,
    smtpUser: "bot@example.com",
    smtpPass: "app-pass",
    smtpFrom: "bot@example.com",
  };
  assert.equal(getEmailStatus(cfg).provider, "smtp");
  const out = await sendEmail(
    { recipient: "to@example.com", subject: "SMTP Test", body: "Body text" },
    cfg,
    { createTransport: mockCreateTransport }
  );
  assert.equal(out.provider, "smtp");
  assert.equal(out.messageId, "<smtp-1@example.com>");
  assert.equal(sentPayload.to, "to@example.com");
});

test("sendEmail rejects when unconfigured", async () => {
  await assert.rejects(
    () => sendEmail({ recipient: "a@b.com", subject: "Hi", body: "Body" }, {}),
    /not configured/i
  );
});

test("buildIcsContent escapes text and produces valid VCALENDAR", () => {
  const ics = buildIcsContent(
    {
      title: "Q4 Review, Team; Ops",
      start: "2026-12-28T10:00:00Z",
      end: "2026-12-28T11:00:00Z",
      description: "Line 1\nLine 2",
      location: "Room A",
    },
    "evt-1@agentflow"
  );
  assert.match(ics, /BEGIN:VCALENDAR/);
  assert.match(ics, /SUMMARY:Q4 Review\\, Team\\; Ops/);
  assert.match(ics, /DESCRIPTION:Line 1\\nLine 2/);
  assert.match(ics, /DTSTART:20261228T100000Z/);
  assert.match(ics, /END:VCALENDAR/);
});

test("createGoogleCalendarEvent posts to Calendar API using access token", async () => {
  let calledUrl = "";
  const mockFetch = async (url, init) => {
    calledUrl = url;
    assert.equal(init.headers.Authorization, "Bearer tok-123");
    return {
      ok: true,
      status: 200,
      json: async () => ({ id: "gcal-evt-1", htmlLink: "https://calendar.google.com/event?eid=1" }),
    };
  };
  const cfg = { googleAccessToken: "tok-123", googleCalendarId: "primary", googleTimeZone: "UTC" };
  assert.equal(getCalendarStatus(cfg).active, true);
  const out = await createGoogleCalendarEvent(
    { title: "Demo Sync", start: "2026-12-29T10:00:00Z", end: "2026-12-29T10:30:00Z" },
    cfg,
    { fetch: mockFetch }
  );
  assert.equal(out.created, true);
  assert.equal(out.externalAction, true);
  assert.equal(out.eventId, "gcal-evt-1");
  assert.match(calledUrl, /googleapis\.com\/calendar\/v3\/calendars\/primary\/events/);
});
