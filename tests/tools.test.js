import test from "node:test";
import assert from "node:assert/strict";
import { validateStep,executeLocal } from "../server/tools.js";
import { executeApproved, planRun } from "../server/engine.js";

test("reject unknown tool",()=>assert.throws(()=>validateStep({tool:"send_email",args:{}},["send_email"])));
test("drafts never send",()=>assert.equal(executeLocal("draft_email",{recipient:"test@example.com",subject:"Demo",body:"Hello"}).externalAction,false));
test("reject reversed event",()=>assert.throws(()=>executeLocal("draft_event",{title:"Demo",start:"2026-12-26T10:00:00Z",end:"2026-12-26T09:00:00Z"})));
test("approval is mandatory",async()=>assert.rejects(executeApproved({status:"pending"},()=>{})));
test("offline planner and approved tool run",async()=>{
  const allowed=["summarize_text"];
  const plan=await planRun("Summarize my sample text.",allowed);
  const result=await executeApproved({status:"approved",allowed,plan},executeLocal);
  assert.equal(result[0].tool,"summarize_text");
});
