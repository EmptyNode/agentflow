import { createSign, randomUUID } from "node:crypto";

function escapeIcsText(value) {
  return String(value || "")
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

function toIcsUtc(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) throw new Error("Invalid ISO date for calendar event");
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

export function buildIcsContent(event, uid = `${randomUUID()}@agentflow`) {
  const dtStamp = toIcsUtc(new Date().toISOString());
  const dtStart = toIcsUtc(event.start);
  const dtEnd = toIcsUtc(event.end);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//AgentFlow//Calendar Integration//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART:${dtStart}`,
    `DTEND:${dtEnd}`,
    `SUMMARY:${escapeIcsText(event.title)}`,
  ];
  if (event.description) {
    lines.push(`DESCRIPTION:${escapeIcsText(event.description)}`);
  }
  if (event.location) {
    lines.push(`LOCATION:${escapeIcsText(event.location)}`);
  }
  lines.push("END:VEVENT", "END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}

function toBase64Url(input) {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

export function getCalendarStatus(config = {}) {
  if (config.googleServiceAccountJson) {
    return {
      active: true,
      provider: "google_service_account",
      calendarId: config.googleCalendarId || "primary",
      icsAvailable: true,
    };
  }
  if (config.googleAccessToken) {
    return {
      active: true,
      provider: "google_oauth_token",
      calendarId: config.googleCalendarId || "primary",
      icsAvailable: true,
    };
  }
  return {
    active: false,
    provider: "ics_only",
    calendarId: null,
    icsAvailable: true,
  };
}

async function fetchServiceAccountToken(serviceAccountJson, fetchImpl) {
  let creds;
  try {
    creds = typeof serviceAccountJson === "string" ? JSON.parse(serviceAccountJson) : serviceAccountJson;
  } catch {
    throw new Error("Invalid GOOGLE_SERVICE_ACCOUNT_JSON: must be valid JSON");
  }
  if (!creds?.client_email || !creds?.private_key) {
    throw new Error("GOOGLE_SERVICE_ACCOUNT_JSON missing client_email or private_key");
  }
  const now = Math.floor(Date.now() / 1000);
  const header = toBase64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = toBase64Url(JSON.stringify({
    iss: creds.client_email,
    scope: "https://www.googleapis.com/auth/calendar.events",
    aud: creds.token_uri || "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  }));
  const unsigned = `${header}.${claim}`;
  const signer = createSign("RSA-SHA256");
  signer.update(unsigned);
  const signature = signer.sign(creds.private_key, "base64url");
  const assertion = `${unsigned}.${signature}`;

  const tokenRes = await fetchImpl(creds.token_uri || "https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  const tokenData = await tokenRes.json().catch(() => ({}));
  if (!tokenRes.ok || !tokenData.access_token) {
    throw new Error(`Google OAuth token exchange failed (${tokenRes.status}): ${tokenData.error_description || tokenData.error || "unknown error"}`);
  }
  return tokenData.access_token;
}

export async function createGoogleCalendarEvent(args, config = {}, deps = {}) {
  const fetchImpl = deps.fetch || globalThis.fetch;
  const status = getCalendarStatus(config);
  const ics = buildIcsContent(args);

  if (!status.active) {
    throw new Error(
      "Google Calendar API is not configured. Set GOOGLE_SERVICE_ACCOUNT_JSON or GOOGLE_CALENDAR_ACCESS_TOKEN (or use draft_event for .ics download)."
    );
  }

  const accessToken = status.provider === "google_service_account"
    ? await fetchServiceAccountToken(config.googleServiceAccountJson, fetchImpl)
    : config.googleAccessToken;

  const calendarId = encodeURIComponent(config.googleCalendarId || "primary");
  const payload = {
    summary: args.title,
    start: { dateTime: args.start, timeZone: config.googleTimeZone || "UTC" },
    end: { dateTime: args.end, timeZone: config.googleTimeZone || "UTC" },
  };
  if (args.description) payload.description = args.description;
  if (args.location) payload.location = args.location;
  if (Array.isArray(args.attendees) && args.attendees.length) {
    payload.attendees = args.attendees.map((email) => ({ email }));
  }

  const res = await fetchImpl(`https://www.googleapis.com/calendar/v3/calendars/${calendarId}/events`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`Google Calendar API error (${res.status}): ${data?.error?.message || "create event failed"}`);
  }

  return {
    created: true,
    externalAction: true,
    provider: "google_calendar",
    eventId: data.id || null,
    htmlLink: data.htmlLink || null,
    title: args.title,
    start: args.start,
    end: args.end,
    ics,
  };
}
