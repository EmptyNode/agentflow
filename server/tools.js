import { z } from "zod";

const nonEmpty = (max) => z.string().trim().min(1).max(max);

export const toolSchemas = {
  draft_email: z.object({
    recipient: z.string().trim().email(),
    subject: nonEmpty(150),
    body: nonEmpty(4000),
  }).strict(),
  draft_event: z.object({
    title: nonEmpty(150),
    start: z.string().trim().datetime({ offset: true }),
    end: z.string().trim().datetime({ offset: true }),
  }).strict(),
  summarize_text: z.object({
    text: nonEmpty(6000),
  }).strict(),
};

export const TOOL_NAMES = Object.freeze(Object.keys(toolSchemas));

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
  if (step.tool === "draft_event" && Date.parse(args.end) <= Date.parse(args.start)) {
    throw new Error("Event end must follow start");
  }
  return { tool: step.tool, args };
}

export function executeLocal(tool, args) {
  const step = validateStep({ tool, args }, TOOL_NAMES);
  if (tool === "summarize_text") {
    const words = step.args.text.split(/\s+/);
    return {
      summary: words.slice(0, 60).join(" "),
      truncated: words.length > 60,
      mode: "extractive-preview",
    };
  }
  return { draft: step.args, externalAction: false, mode: "local-preview" };
}
