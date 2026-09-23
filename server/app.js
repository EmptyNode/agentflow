import express from "express";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { planRun, executeApproved } from "./engine.js";
import { callPreviewTool } from "./mcp-client.js";
import { TOOL_NAMES } from "./tools.js";
import { appendAudit } from "./store.js";
import { securityHeaders, requestId, createRateLimiter } from "./middleware.js";

const toolEnum = z.enum(TOOL_NAMES);
const createRunSchema = z.object({
  instruction: z.string().trim().min(1).max(4000),
  allowed: z.array(toolEnum).min(1).max(TOOL_NAMES.length),
});

const route = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export function createApp({
  store,
  model = null,
  callTool = callPreviewTool,
  bodyLimit = "64kb",
  mcpTimeoutMs = 10000,
  rateLimitMax = 120,
  rateLimitWindowMs = 60000,
  staticDir = fileURLToPath(new URL("../dist/", import.meta.url)),
} = {}) {
  const app = express();
  const startedAt = Date.now();
  const runTool = (name, args) => callTool(name, args, { timeoutMs: mcpTimeoutMs });

  app.disable("x-powered-by");
  app.use(securityHeaders);
  app.use(requestId);
  app.use(express.json({ limit: bodyLimit }));
  app.use("/api", createRateLimiter({ max: rateLimitMax, windowMs: rateLimitWindowMs }));

  app.get("/api/tools", (req, res) => res.json(TOOL_NAMES));

  app.get("/api/runs", route(async (req, res) => {
    const runs = await store.list({ limit: 30 });
    res.json(runs);
  }));

  app.post("/api/runs", route(async (req, res) => {
    const { instruction, allowed } = createRunSchema.parse(req.body);
    const uniqueAllowed = [...new Set(allowed)];
    const plan = await planRun(instruction, uniqueAllowed, model);
    const now = new Date().toISOString();
    const run = appendAudit(
      {
        id: randomUUID(),
        instruction,
        allowed: uniqueAllowed,
        plan,
        status: "pending",
        plannerMode: model ? "llm" : "offline",
        createdAt: now,
        updatedAt: now,
        audit: [],
      },
      "created",
      model ? "Planned via configured LLM" : "Planned via offline heuristic planner"
    );
    await store.save(run);
    res.status(201).json(run);
  }));

  app.post("/api/runs/:id/approve", route(async (req, res) => {
    if (req.body?.confirm !== true) {
      return res.status(400).json({ error: "Confirmation required", code: "CONFIRM_REQUIRED" });
    }
    const run = await store.claim(req.params.id);
    if (!run) {
      return res.status(409).json({ error: "Run missing or not pending", code: "INVALID_STATE" });
    }
    let finalized;
    try {
      const results = await executeApproved({ ...run, status: "approved" }, runTool);
      finalized = appendAudit(
        { ...run, results, status: "completed", completedAt: new Date().toISOString() },
        "completed",
        `Executed ${results.length} preview step${results.length === 1 ? "" : "s"}`
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Preview execution failed";
      finalized = appendAudit(
        { ...run, status: "failed", error: msg },
        "failed",
        msg
      );
    }
    await store.save(finalized);
    res.json(finalized);
  }));

  app.locals.startedAt = startedAt;
  app.use("/api", (req, res) => {
    res.status(404).json({ error: "API route not found", code: "NOT_FOUND" });
  });

  if (staticDir) {
    app.use(express.static(staticDir));
  }

  app.use((err, req, res, next) => {
    if (err instanceof SyntaxError && err.status === 400 && "body" in err) {
      return res.status(400).json({ error: "Malformed JSON request body", code: "INVALID_JSON" });
    }
    if (err instanceof z.ZodError) {
      const detail = err.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ");
      return res.status(400).json({ error: `Invalid input: ${detail}`, code: "VALIDATION_ERROR" });
    }
    const message = err instanceof Error ? err.message : "Unable to process request";
    res.status(400).json({ error: message, code: "REQUEST_ERROR", requestId: req.id });
  });

  return app;
}
