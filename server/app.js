import express from "express";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { planRun, executeApproved, validatePlan } from "./engine.js";
import { callPreviewTool } from "./mcp-client.js";
import { TOOL_NAMES, toolCatalog } from "./tools.js";
import { appendAudit, RUN_STATUSES } from "./store.js";
import { securityHeaders, requestId, createRateLimiter } from "./middleware.js";
import { promptTemplates } from "./templates.js";
import { formatRunJson, formatRunMarkdown } from "./exporter.js";

const toolEnum = z.enum(TOOL_NAMES);

const createRunSchema = z.object({
  instruction: z.string().trim().min(1).max(4000),
  allowed: z.array(toolEnum).min(1).max(TOOL_NAMES.length),
});

const updatePlanSchema = z.object({
  plan: z.array(z.object({
    tool: toolEnum,
    args: z.record(z.unknown()),
  })).min(1).max(3),
});

const rejectSchema = z.object({
  reason: z.string().trim().max(300).optional(),
}).optional();

const route = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export function createApp({
  store,
  model = null,
  callTool = callPreviewTool,
  bodyLimit = "64kb",
  mcpTimeoutMs = 10000,
  rateLimitMax = 120,
  rateLimitWindowMs = 60000,
  trustProxy = false,
  staticDir = fileURLToPath(new URL("../dist/", import.meta.url)),
} = {}) {
  const app = express();
  const startedAt = Date.now();
  const runTool = (name, args) => callTool(name, args, { timeoutMs: mcpTimeoutMs });

  app.disable("x-powered-by");
  if (trustProxy) app.set("trust proxy", 1);
  app.use(securityHeaders);
  app.use(requestId);
  app.use(express.json({ limit: bodyLimit }));
  app.use("/api", createRateLimiter({ max: rateLimitMax, windowMs: rateLimitWindowMs }));

  app.get("/api/health", (req, res) => {
    res.json({
      status: "ok",
      version: "0.2.0",
      storeMode: store.mode,
      plannerMode: model ? "llm" : "offline",
      uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
    });
  });

  app.get("/api/tools", (req, res) => {
    if (req.query.format === "names") return res.json(TOOL_NAMES);
    res.json(toolCatalog);
  });

  app.get("/api/templates", (req, res) => res.json(promptTemplates));

  app.get("/api/stats", route(async (req, res) => {
    res.json(await store.stats());
  }));

  app.get("/api/runs", route(async (req, res) => {
    const rawStatus = typeof req.query.status === "string" ? req.query.status : "all";
    const status = rawStatus === "all" || RUN_STATUSES.includes(rawStatus) ? rawStatus : "all";
    const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 120) : "";
    const limit = Math.min(Math.max(1, Number(req.query.limit) || 30), 100);
    const offset = Math.max(0, Number(req.query.offset) || 0);
    res.json(await store.list({ limit, offset, status, q }));
  }));

  app.get("/api/runs/:id", route(async (req, res) => {
    const run = await store.get(req.params.id);
    if (!run) return res.status(404).json({ error: "Run not found", code: "NOT_FOUND" });
    res.json(run);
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

  app.patch("/api/runs/:id", route(async (req, res) => {
    const existing = await store.get(req.params.id);
    if (!existing) return res.status(404).json({ error: "Run not found", code: "NOT_FOUND" });
    if (existing.status !== "pending") {
      return res.status(409).json({ error: "Only pending runs can be edited", code: "INVALID_STATE" });
    }
    const { plan } = updatePlanSchema.parse(req.body);
    const validated = validatePlan(plan, existing.allowed);
    const updated = await store.updatePlan(req.params.id, validated);
    if (!updated) {
      return res.status(409).json({ error: "Run is no longer pending", code: "INVALID_STATE" });
    }
    res.json(updated);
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
      const continueOnError = Boolean(req.body?.continueOnError);
      const results = await executeApproved({ ...run, status: "approved" }, runTool, { continueOnError });
      const hasFailure = results.some((r) => r.status === "failed");
      finalized = appendAudit(
        {
          ...run,
          results,
          status: hasFailure ? "failed" : "completed",
          completedAt: new Date().toISOString(),
          ...(hasFailure ? { error: "One or more preview steps failed" } : {}),
        },
        hasFailure ? "failed" : "completed",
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

  app.post("/api/runs/:id/reject", route(async (req, res) => {
    const parsed = rejectSchema.parse(req.body);
    const rejected = await store.reject(req.params.id, parsed?.reason || "");
    if (!rejected) {
      return res.status(409).json({ error: "Run missing or not pending", code: "INVALID_STATE" });
    }
    res.json(rejected);
  }));

  app.delete("/api/runs/:id", route(async (req, res) => {
    const outcome = await store.remove(req.params.id);
    if (!outcome.deleted) {
      const status = outcome.reason === "running" ? 409 : 404;
      const error = outcome.reason === "running" ? "Cannot delete a running task" : "Run not found";
      return res.status(status).json({ error, code: outcome.reason === "running" ? "INVALID_STATE" : "NOT_FOUND" });
    }
    res.json({ deleted: true, id: req.params.id });
  }));

  app.post("/api/runs/:id/retry", route(async (req, res) => {
    const run = await store.prepareRetry(req.params.id);
    if (!run) {
      return res.status(409).json({ error: "Only failed runs can be retried", code: "INVALID_STATE" });
    }
    let finalized;
    try {
      const results = await executeApproved({ ...run, status: "approved" }, runTool);
      finalized = appendAudit(
        { ...run, results, status: "completed", completedAt: new Date().toISOString() },
        "completed",
        `Retry succeeded (${results.length} step${results.length === 1 ? "" : "s"})`
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Retry failed";
      finalized = appendAudit({ ...run, status: "failed", error: msg }, "failed", msg);
    }
    await store.save(finalized);
    res.json(finalized);
  }));

  app.post("/api/runs/:id/duplicate", route(async (req, res) => {
    const source = await store.get(req.params.id);
    if (!source) return res.status(404).json({ error: "Run not found", code: "NOT_FOUND" });
    const now = new Date().toISOString();
    const copy = appendAudit(
      {
        id: randomUUID(),
        instruction: source.instruction,
        allowed: [...source.allowed],
        plan: structuredClone(source.plan),
        status: "pending",
        plannerMode: source.plannerMode || "offline",
        duplicatedFrom: source.id,
        createdAt: now,
        updatedAt: now,
        audit: [],
      },
      "duplicated",
      `Cloned from run ${source.id}`
    );
    await store.save(copy);
    res.status(201).json(copy);
  }));

  app.get("/api/runs/:id/export", route(async (req, res) => {
    const run = await store.get(req.params.id);
    if (!run) return res.status(404).json({ error: "Run not found", code: "NOT_FOUND" });
    const format = req.query.format === "markdown" || req.query.format === "md" ? "markdown" : "json";
    if (format === "markdown") {
      res.setHeader("Content-Type", "text/markdown; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="agentflow-${run.id}.md"`);
      return res.send(formatRunMarkdown(run));
    }
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="agentflow-${run.id}.json"`);
    return res.send(formatRunJson(run));
  }));

  app.locals.startedAt = startedAt;
  app.use("/api", (req, res) => {
    res.status(404).json({ error: "API route not found", code: "NOT_FOUND" });
  });

  if (staticDir) {
    app.use(express.static(staticDir));
    app.get("*", (req, res, next) => {
      if (req.path.startsWith("/api/")) return next();
      res.sendFile(path.join(staticDir, "index.html"), (err) => {
        if (err) next();
      });
    });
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
