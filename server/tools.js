import { z } from "zod";

export const toolSchemas = {
  draft_email: z.object({ recipient: z.string().email(), subject: z.string().min(1).max(150), body: z.string().min(1).max(4000) }).strict(),
  draft_event: z.object({ title: z.string().min(1).max(150), start: z.string().datetime({offset:true}), end: z.string().datetime({offset:true}) }).strict(),
  summarize_text: z.object({ text: z.string().min(1).max(6000) }).strict()
};
export function validateStep(step, allowed) {
  if (!allowed.includes(step.tool) || !Object.hasOwn(toolSchemas, step.tool)) throw new Error("Tool not allowed");
  const args = toolSchemas[step.tool].parse(step.args);
  if (step.tool === "draft_event" && Date.parse(args.end) <= Date.parse(args.start)) throw new Error("Event end must follow start");
  return {tool:step.tool,args};
}
export function executeLocal(tool, args) {
  const step = validateStep({tool,args}, Object.keys(toolSchemas));
  if (tool === "summarize_text") return {summary:step.args.text.split(/\s+/).slice(0,60).join(" "), truncated:step.args.text.split(/\s+/).length>60, mode:"extractive-preview"};
  return {draft:step.args, externalAction:false, mode:"local-preview"};
}
