import { z } from "zod";
import { buildIcsContent } from "./integrations/calendar.js";

const nonEmpty = (max) => z.string().trim().min(1).max(max);

export const toolSchemas = {
  draft_email: z.object({
    recipient: z.string().trim().email(),
    subject: nonEmpty(150),
    body: nonEmpty(4000),
  }).strict(),
  send_email: z.object({
    recipient: z.string().trim().email(),
    subject: nonEmpty(150),
    body: nonEmpty(4000),
  }).strict(),
  draft_event: z.object({
    title: nonEmpty(150),
    start: z.string().trim().datetime({ offset: true }),
    end: z.string().trim().datetime({ offset: true }),
    description: z.string().trim().max(2000).optional(),
    location: z.string().trim().max(300).optional(),
  }).strict(),
  create_event: z.object({
    title: nonEmpty(150),
    start: z.string().trim().datetime({ offset: true }),
    end: z.string().trim().datetime({ offset: true }),
    description: z.string().trim().max(2000).optional(),
    location: z.string().trim().max(300).optional(),
    attendees: z.array(z.string().trim().email()).max(20).optional(),
  }).strict(),
  summarize_text: z.object({
    text: nonEmpty(6000),
  }).strict(),
  draft_note: z.object({
    title: nonEmpty(150),
    content: nonEmpty(4000),
    tags: z.array(z.string().trim().min(1).max(32)).max(8).optional().default([]),
  }).strict(),
  extract_action_items: z.object({
    text: nonEmpty(6000),
  }).strict(),
  classify_priority: z.object({
    text: nonEmpty(4000),
  }).strict(),
};

export const TOOL_NAMES = Object.freeze(Object.keys(toolSchemas));
export const EXTERNAL_ACTION_TOOLS = new Set(["send_email", "create_event"]);

export const toolCatalog = Object.freeze([
  {
    name: "summarize_text",
    label: "Summarize Text",
    category: "analysis",
    description: "Produce a sentence-aware extractive preview with word and reading-time metrics.",
    fields: ["text"],
    offlineReady: true,
    externalAction: false,
  },
  {
    name: "draft_email",
    label: "Draft Email",
    category: "communication",
    description: "Compose a local email draft preview with validated recipient, subject, and body. Never sends.",
    fields: ["recipient", "subject", "body"],
    offlineReady: true,
    externalAction: false,
  },
  {
    name: "send_email",
    label: "Send Email (Real)",
    category: "communication",
    description: "Sends a real email via configured Resend API or SMTP only after explicit user approval.",
    fields: ["recipient", "subject", "body"],
    offlineReady: false,
    externalAction: true,
    requiresIntegration: "email",
  },
  {
    name: "draft_event",
    label: "Draft Event (.ics)",
    category: "scheduling",
    description: "Create a calendar event preview with duration calculation and downloadable RFC 5545 .ics invite.",
    fields: ["title", "start", "end", "description", "location"],
    offlineReady: true,
    externalAction: false,
  },
  {
    name: "create_event",
    label: "Create Google Event (Real)",
    category: "scheduling",
    description: "Creates a real event in Google Calendar and generates a downloadable .ics invite on approval.",
    fields: ["title", "start", "end", "description", "location", "attendees"],
    offlineReady: false,
    externalAction: true,
    requiresIntegration: "calendar",
  },
  {
    name: "draft_note",
    label: "Draft Note",
    category: "notes",
    description: "Structure a local markdown-ready note preview with normalized tags.",
    fields: ["title", "content", "tags"],
    offlineReady: true,
    externalAction: false,
  },
  {
    name: "extract_action_items",
    label: "Extract Actions",
    category: "analysis",
    description: "Detect checklist items, TODO lines, and action-oriented sentences from text.",
    fields: ["text"],
    offlineReady: true,
    externalAction: false,
  },
  {
    name: "classify_priority",
    label: "Classify Priority",
    category: "analysis",
    description: "Score urgency signals (urgent, high, medium, low) using deterministic heuristics.",
    fields: ["text"],
    offlineReady: true,
    externalAction: false,
  },
]);

export function getToolMetadata(name) {
  return toolCatalog.find((t) => t.name === name) || null;
}

export function normalizeAllowed(allowed) {
  if (!Array.isArray(allowed) || allowed.length === 0) {
    throw new Error("At least one allowed tool is required");
  }
  const unique = [...new Set(allowed)];
  for (const name of unique) {
    if (!Object.hasOwn(toolSchemas, name)) {
      throw new Error(`Unknown tool: ${name}`);
    }
  }
  return unique;
}

export function validateStep(step, allowed) {
  const allowedSet = normalizeAllowed(allowed);
  if (!step || typeof step !== "object") throw new Error("Step must be an object");
  if (!allowedSet.includes(step.tool)) {
    throw new Error(`Tool not allowed: ${String(step.tool)}`);
  }
  const parsed = toolSchemas[step.tool].safeParse(step.args);
  if (!parsed.success) {
    const detail = parsed.error.issues.map((i) => `${i.path.join(".") || "args"}: ${i.message}`).join("; ");
    throw new Error(`Invalid arguments for ${step.tool}: ${detail}`);
  }
  const args = parsed.data;
  if ((step.tool === "draft_event" || step.tool === "create_event") && Date.parse(args.end) <= Date.parse(args.start)) {
    throw new Error("Event end must follow start");
  }
  return { tool: step.tool, args };
}

function formatDuration(minutes) {
  if (minutes < 60) return `${minutes}m`;
  const hrs = Math.floor(minutes / 60);
  const rem = minutes % 60;
  return rem ? `${hrs}h ${rem}m` : `${hrs}h`;
}

function summarizeExtractive(text) {
  const words = text.split(/\s+/).filter(Boolean);
  const sentences = text.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
  const maxWords = 60;
  let summary = "";
  let truncated = false;

  if (words.length <= maxWords) {
    summary = text;
  } else {
    const selected = [];
    let count = 0;
    for (const sentence of sentences) {
      const sWords = sentence.split(/\s+/).length;
      if (selected.length > 0 && count + sWords > maxWords) {
        truncated = true;
        break;
      }
      if (sWords > maxWords && selected.length === 0) {
        summary = words.slice(0, maxWords).join(" ");
        truncated = true;
        break;
      }
      selected.push(sentence);
      count += sWords;
    }
    if (!summary) summary = selected.join(" ");
  }

  return {
    summary,
    truncated,
    wordCount: words.length,
    sentenceCount: Math.max(sentences.length, 1),
    characterCount: text.length,
    readingTimeSeconds: Math.max(1, Math.round((words.length / 200) * 60)),
    externalAction: false,
    mode: "extractive-preview",
  };
}

const ACTION_PATTERN = /^(?:[-*]\s*\[\s?\]|[-*]\s+|\d+\.\s+|todo:|action:)/i;
const ACTION_VERB_PATTERN = /\b(?:send|draft|schedule|review|update|prepare|fix|deploy|write|check|follow up|share|create|confirm|book|submit)\b/i;

function extractActionItems(text) {
  const candidates = text
    .split(/\r?\n|(?<=[.!?])\s+/)
    .map((line) => line.trim())
    .filter(Boolean);

  const items = [];
  for (const line of candidates) {
    if (ACTION_PATTERN.test(line) || ACTION_VERB_PATTERN.test(line)) {
      const cleaned = line.replace(ACTION_PATTERN, "").trim();
      if (cleaned && !items.includes(cleaned)) {
        items.push(cleaned);
      }
    }
    if (items.length >= 12) break;
  }

  return {
    items,
    count: items.length,
    externalAction: false,
    mode: "heuristic-preview",
  };
}

const URGENT_TERMS = ["urgent", "asap", "outage", "critical", "blocker", "immediately", "sev1", "down", "security"];
const HIGH_TERMS = ["deadline", "today", "tomorrow", "important", "escalation", "regression", "broken", "priority"];
const LOW_TERMS = ["later", "someday", "optional", "fyi", "whenever", "nice to have", "backlog", "low"];

function classifyPriority(text) {
  const lower = text.toLowerCase();
  const matchedUrgent = URGENT_TERMS.filter((t) => lower.includes(t));
  const matchedHigh = HIGH_TERMS.filter((t) => lower.includes(t));
  const matchedLow = LOW_TERMS.filter((t) => lower.includes(t));

  let level = "medium";
  let score = 50;
  let signals = [];

  if (matchedUrgent.length > 0) {
    level = "urgent";
    score = Math.min(100, 85 + matchedUrgent.length * 5);
    signals = matchedUrgent;
  } else if (matchedHigh.length > 0) {
    level = "high";
    score = Math.min(84, 65 + matchedHigh.length * 6);
    signals = matchedHigh;
  } else if (matchedLow.length > 0) {
    level = "low";
    score = Math.max(10, 30 - matchedLow.length * 5);
    signals = matchedLow;
  }

  return {
    level,
    score,
    signals,
    externalAction: false,
    mode: "heuristic-preview",
  };
}

export function executeLocal(tool, args) {
  const step = validateStep({ tool, args }, TOOL_NAMES);
  if (EXTERNAL_ACTION_TOOLS.has(tool)) {
    throw new Error(`Tool "${tool}" executes a real external action and must run via the approved integration executor.`);
  }
  if (tool === "summarize_text") return summarizeExtractive(step.args.text);
  if (tool === "draft_event") {
    const startMs = Date.parse(step.args.start);
    const endMs = Date.parse(step.args.end);
    const durationMinutes = Math.round((endMs - startMs) / 60000);
    return {
      draft: step.args,
      durationMinutes,
      durationLabel: formatDuration(durationMinutes),
      sameDay: step.args.start.slice(0, 10) === step.args.end.slice(0, 10),
      ics: buildIcsContent(step.args),
      externalAction: false,
      mode: "local-preview",
    };
  }
  if (tool === "draft_note") {
    const normalizedTags = [...new Set((step.args.tags || []).map((t) => t.toLowerCase()))];
    return {
      draft: { ...step.args, tags: normalizedTags },
      wordCount: step.args.content.split(/\s+/).filter(Boolean).length,
      externalAction: false,
      mode: "local-preview",
    };
  }
  if (tool === "extract_action_items") return extractActionItems(step.args.text);
  if (tool === "classify_priority") return classifyPriority(step.args.text);
  return { draft: step.args, externalAction: false, mode: "local-preview" };
}
