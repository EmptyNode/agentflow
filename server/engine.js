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
      if (model) {
        raw = await model.withStructuredOutput(planSchema).invoke([
          [
            "system",
            `Return 1 to 3 tool calls strictly from the allowed list: ${state.allowed.join(", ")}. ` +
              `Each argsJson must be a valid JSON object string matching the tool schema: ` +
              `draft_email/send_email: {recipient, subject, body}; ` +
              `draft_event/create_event: {title, start, end (ISO 8601 with timezone offset), optional description, location}; ` +
              `draft_note: {title, content, optional tags[]}; ` +
              `summarize_text/extract_action_items/classify_priority: {text}. ` +
              `Never execute actions directly; plans require user approval. Current UTC time: ${new Date().toISOString()}.`,
          ],
          ["human", state.instruction],
        ]);
      } else {
        raw = buildOfflinePlan(state.instruction, state.allowed);
      }

      if (!raw || !Array.isArray(raw.steps) || raw.steps.length < 1 || raw.steps.length > 3) {
        throw new Error("Planner must return between 1 and 3 steps");
      }

      const plan = raw.steps.map((step, index) => {
        const args = parseArgsJson(step.argsJson, step.tool, index);
        return validateStep({ tool: step.tool, args }, state.allowed);
      });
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
