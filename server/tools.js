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

export function validateStep(step, allowed) {
  if (!step || typeof step !== "object") throw new Error("Step must be an object");
  if (!allowed.includes(step.tool) || !Object.hasOwn(toolSchemas, step.tool)) {
    throw new Error("Tool not allowed");
  }
  const args = toolSchemas[step.tool].parse(step.args);
  if (step.tool === "draft_event" && Date.parse(args.end) <= Date.parse(args.start)) {
    throw new Error("Event end must follow start");
  }
  return { tool: step.tool, args };
}

export function executeLocal(tool, args) {
  const step = validateStep({ tool, args }, Object.keys(toolSchemas));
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
