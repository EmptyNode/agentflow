import { Annotation, StateGraph, START, END } from "@langchain/langgraph";
import { z } from "zod";
import { TOOL_NAMES, normalizeAllowed, validateStep } from "./tools.js";

const State = Annotation.Root({
  instruction: Annotation(),
  allowed: Annotation(),
  plan: Annotation(),
});

const toolEnum = z.enum(TOOL_NAMES);
const planSchema = z.object({
  steps: z.array(z.object({
    tool: toolEnum,
    argsJson: z.string(),
  })).min(1).max(3),
});

function extractTextContent(response) {
  if (typeof response === "string") return response;
  const content = response?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === "string" ? part : part?.text || ""))
      .join("\n");
  }
  return "";
}

function parseJsonObjectFromText(rawText) {
  const trimmed = String(rawText || "").trim();
  if (!trimmed) throw new Error("LLM returned an empty response");

  // Strip optional markdown code fences (```json ... ```)
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;

  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start !== -1 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1));
    }
    throw new Error("LLM did not return valid JSON");
  }
}

export function parseLlmPlanResponse(response) {
  const raw = parseJsonObjectFromText(extractTextContent(response));
  if (!raw || !Array.isArray(raw.steps) || raw.steps.length < 1 || raw.steps.length > 3) {
    throw new Error("Planner must return between 1 and 3 steps");
  }
  return raw.steps.map((step, index) => {
    if (!step || typeof step !== "object" || !step.tool) {
      throw new Error(`Step ${index + 1} is missing tool name`);
    }
    if (step.args !== undefined && step.args !== null) {
      const args = typeof step.args === "string"
        ? parseArgsJson(step.args, step.tool, index)
        : step.args;
      if (!args || typeof args !== "object" || Array.isArray(args)) {
        throw new Error(`Step ${index + 1} (${step.tool}) arguments must be an object`);
      }
      return { tool: step.tool, args };
    }
    return { tool: step.tool, args: parseArgsJson(step.argsJson, step.tool, index) };
  });
}

function buildPlannerSystemPrompt(allowed) {
  return [
    "You are AgentFlow's planning engine.",
    "Respond with ONLY a single valid JSON object (no markdown, no explanation, no code fences).",
    `Use 1 to 3 steps chosen STRICTLY from allowed tools: ${allowed.join(", ")}.`,
    'JSON format: {"steps":[{"tool":"<tool_name>","args":{...}}]}',
    "Exact argument schemas:",
    '- summarize_text: {"text": string}',
    '- extract_action_items: {"text": string}',
    '- classify_priority: {"text": string}',
    '- draft_note: {"title": string, "content": string, "tags": string[] (optional)}',
    '- draft_email or send_email: {"recipient": valid email string, "subject": string, "body": string}',
    '- draft_event or create_event: {"title": string, "start": ISO-8601 datetime with offset, "end": ISO-8601 datetime with offset, "description": string (optional), "location": string (optional)}',
    "Event end must be strictly after start. Never execute actions directly; plans require user approval.",
    `Current UTC time: ${new Date().toISOString()}.`,
  ].join("\n");
}

function parseArgsJson(raw, toolName, index) {
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("expected a JSON object");
    }
    return parsed;
  } catch (error) {
    const reason = error instanceof Error ? error.message : "invalid JSON";
    throw new Error(`Step ${index + 1} (${toolName}) returned malformed arguments JSON: ${reason}`);
  }
}

export function validatePlan(plan, allowed) {
  const normalizedAllowed = normalizeAllowed(allowed);
  if (!Array.isArray(plan) || plan.length < 1 || plan.length > 3) {
    throw new Error("Plan must contain between 1 and 3 steps");
  }
  return plan.map((step) => validateStep(step, normalizedAllowed));
}

function buildOfflineEmail(text) {
  const emailMatch = text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  const recipient = emailMatch ? emailMatch[0] : "recipient@example.com";
  const subject = text.split(/[\r\n.!?]/)[0].trim().slice(0, 72) || "Follow-up from AgentFlow";
  return { recipient, subject, body: text.slice(0, 4000) };
}

function buildOfflineEvent(text) {
  const start = new Date(Date.now() + 24 * 60 * 60 * 1000);
  start.setMinutes(0, 0, 0);
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  const title = text.split(/[\r\n.!?]/)[0].trim().slice(0, 80) || "Scheduled event";
  return { title, start: start.toISOString(), end: end.toISOString() };
}

function buildOfflineNote(text) {
  const title = text.split(/[\r\n.!?]/)[0].trim().slice(0, 80) || "Quick note";
  const hashTags = [...text.matchAll(/#([a-zA-Z0-9_-]{2,24})/g)].map((m) => m[1].toLowerCase());
  return { title, content: text.slice(0, 4000), tags: hashTags.slice(0, 8) };
}

export function buildOfflinePlan(instruction, allowed) {
  const lower = instruction.toLowerCase();
  const steps = [];

  const maybeAdd = (tool, args) => {
    if (steps.length < 3 && allowed.includes(tool) && !steps.some((s) => s.tool === tool)) {
      steps.push({ tool, argsJson: JSON.stringify(args) });
    }
  };

  if (/\b(email|mail|reply|message|send)\b/i.test(lower) || /@/.test(instruction)) {
    if (allowed.includes("send_email")) maybeAdd("send_email", buildOfflineEmail(instruction));
    else maybeAdd("draft_email", buildOfflineEmail(instruction));
  }
  if (/\b(meeting|event|calendar|schedule|call|sync)\b/i.test(lower)) {
    if (allowed.includes("create_event")) maybeAdd("create_event", buildOfflineEvent(instruction));
    else maybeAdd("draft_event", buildOfflineEvent(instruction));
  }
  if (/\b(note|memo|journal|capture|write down)\b/i.test(lower)) {
    maybeAdd("draft_note", buildOfflineNote(instruction));
  }
  if (/\b(todo|action|task|checklist|follow[-\s]?up)\b/i.test(lower)) {
    maybeAdd("extract_action_items", { text: instruction });
  }
  if (/\b(urgent|priority|triage|severity|important|asap|outage)\b/i.test(lower)) {
    maybeAdd("classify_priority", { text: instruction });
  }
  if (/\b(summary|summarize|tl;?dr|brief|recap)\b/i.test(lower)) {
    maybeAdd("summarize_text", { text: instruction });
  }

  if (steps.length === 0) {
    const fallback = allowed[0];
    if (fallback === "draft_email" || fallback === "send_email") maybeAdd(fallback, buildOfflineEmail(instruction));
    else if (fallback === "draft_event" || fallback === "create_event") maybeAdd(fallback, buildOfflineEvent(instruction));
    else if (fallback === "draft_note") maybeAdd("draft_note", buildOfflineNote(instruction));
    else maybeAdd(fallback, { text: instruction });
  }

  return { steps };
}

export async function planRun(instruction, allowed, model = null) {
  const safeInstruction = String(instruction || "").trim();
  if (!safeInstruction) throw new Error("Instruction cannot be empty");
  const normalizedAllowed = normalizeAllowed(allowed);

  const builder = new StateGraph(State)
    .addNode("generatePlan", async (state) => {
      let raw;
      let normalizedSteps;
      if (model) {
        const messages = [
          ["system", buildPlannerSystemPrompt(state.allowed)],
          ["human", state.instruction],
        ];
        if (typeof model.invoke === "function") {
          // Universal JSON invocation avoids OpenAI-specific $schema/additionalProperties errors on Gemini & OpenRouter
          const response = await model.invoke(messages);
          normalizedSteps = parseLlmPlanResponse(response);
        } else {
          raw = await model.withStructuredOutput(planSchema).invoke(messages);
          if (!raw || !Array.isArray(raw.steps) || raw.steps.length < 1 || raw.steps.length > 3) {
            throw new Error("Planner must return between 1 and 3 steps");
          }
          normalizedSteps = raw.steps.map((step, index) => ({
            tool: step.tool,
            args: parseArgsJson(step.argsJson, step.tool, index),
          }));
        }
      } else {
        raw = buildOfflinePlan(state.instruction, state.allowed);
        normalizedSteps = raw.steps.map((step, index) => ({
          tool: step.tool,
          args: parseArgsJson(step.argsJson, step.tool, index),
        }));
      }

      if (!Array.isArray(normalizedSteps) || normalizedSteps.length < 1 || normalizedSteps.length > 3) {
        throw new Error("Planner must return between 1 and 3 steps");
      }

      const plan = normalizedSteps.map((step) => validateStep(step, state.allowed));
      return { plan };
    })
    .addEdge(START, "generatePlan")
    .addEdge("generatePlan", END);

  const result = await builder.compile().invoke({
    instruction: safeInstruction,
    allowed: normalizedAllowed,
  });
  return result.plan;
}

export async function executeApproved(run, callTool, options = {}) {
  if (run.status !== "approved") throw new Error("Explicit approval required");
  const plan = validatePlan(run.plan, run.allowed);
  const continueOnError = Boolean(options.continueOnError);
  const results = [];
  for (let i = 0; i < plan.length; i++) {
    const step = plan[i];
    const started = performance.now();
    try {
      const result = await callTool(step.tool, step.args);
      results.push({
        stepIndex: i,
        tool: step.tool,
        status: "completed",
        durationMs: Math.max(0, Math.round(performance.now() - started)),
        result,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Step execution failed";
      if (!continueOnError) throw new Error(`Step ${i + 1} (${step.tool}) failed: ${message}`);
      results.push({
        stepIndex: i,
        tool: step.tool,
        status: "failed",
        durationMs: Math.max(0, Math.round(performance.now() - started)),
        error: message,
      });
    }
  }
  return results;
}
