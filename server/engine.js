import { Annotation, StateGraph, START, END } from "@langchain/langgraph";
import { z } from "zod";
import { validateStep } from "./tools.js";

const State = Annotation.Root({
  instruction: Annotation(), allowed: Annotation(), plan: Annotation()
});
const planSchema = z.object({steps:z.array(z.object({
  tool:z.enum(["draft_email","draft_event","summarize_text"]),
  argsJson:z.string()
})).min(1).max(3)});

export async function planRun(instruction, allowed, model = null) {
  const builder = new StateGraph(State).addNode("generatePlan", async state => {
    let raw;
    if (model) {
      raw = await model.withStructuredOutput(planSchema).invoke([
        ["system", "Return one to three local preview tool calls only. Allowed tools: "+state.allowed.join(", ")+". Arguments as JSON strings. draft_email: recipient,subject,body. draft_event: title,start,end ISO dates. summarize_text: text. Never execute actions."],
        ["human",state.instruction]
      ]);
    } else {
      raw = {steps:[{tool:"summarize_text",argsJson:JSON.stringify({text:state.instruction})}]};
    }
    return {plan: raw.steps.map(s=>validateStep({tool:s.tool,args:JSON.parse(s.argsJson)},state.allowed))};
  }).addEdge(START,"generatePlan").addEdge("generatePlan",END);
  const result = await builder.compile().invoke({instruction,allowed});
  return result.plan;
}

export async function executeApproved(run, callTool) {
  if (run.status !== "approved") throw new Error("Explicit approval required");
  if (!Array.isArray(run.plan) || run.plan.length < 1 || run.plan.length > 3) throw new Error("Invalid plan size");
  const results = [];
  for (const input of run.plan) {
    const step = validateStep(input, run.allowed);
    results.push({tool:step.tool,result:await callTool(step.tool,step.args)});
  }
  return results;
}
