import test from "node:test";
import assert from "node:assert/strict";
import { promptTemplates } from "../server/templates.js";
import { normalizeAllowed } from "../server/tools.js";
import { planRun } from "../server/engine.js";

test("all prompt templates reference valid tools and plan cleanly offline", async () => {
  assert.ok(promptTemplates.length >= 4);
  const ids = new Set();
  for (const tpl of promptTemplates) {
    assert.ok(!ids.has(tpl.id), `Duplicate template id: ${tpl.id}`);
    ids.add(tpl.id);
    const allowed = normalizeAllowed(tpl.allowed);
    const plan = await planRun(tpl.instruction, allowed);
    assert.ok(plan.length >= 1 && plan.length <= 3);
  }
});
