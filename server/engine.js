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
            `Return one to three local preview tool calls only. Allowed tools: ${state.allowed.join(", ")}. Arguments must be valid JSON strings. Never execute external actions.`,
          ],
          ["human", state.instruction],
        ]);
      } else {
        raw = {
          steps: [{ tool: "summarize_text", argsJson: JSON.stringify({ text: state.instruction }) }],
        };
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

export async function executeApproved(run, callTool) {
  if (run.status !== "approved") throw new Error("Explicit approval required");
  if (!Array.isArray(run.plan) || run.plan.length < 1 || run.plan.length > 3) {
    throw new Error("Invalid plan size");
  }
  const results = [];
  for (const input of run.plan) {
    const step = validateStep(input, run.allowed);
    results.push({ tool: step.tool, result: await callTool(step.tool, step.args) });
  }
  return results;
}
