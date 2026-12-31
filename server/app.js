import express from "express";
import { randomBytes, randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { planRun, executeApproved, validatePlan } from "./engine.js";
import { callPreviewTool } from "./mcp-client.js";
import { TOOL_NAMES, EXTERNAL_ACTION_TOOLS, toolCatalog } from "./tools.js";
import { appendAudit, RUN_STATUSES } from "./store.js";
import { securityHeaders, requestId, createRateLimiter } from "./middleware.js";
import { promptTemplates } from "./templates.js";
import { formatRunJson, formatRunMarkdown } from "./exporter.js";
import {
  attachSessionUser,
  hashPassword,
  requireAuth as requireAuthMiddleware,
  serializeClearSessionCookie,
  serializeSessionCookie,
  signSessionToken,
  verifyPassword,
} from "./auth.js";
import { buildIcsContent } from "./integrations/calendar.js";

const toolEnum = z.enum(TOOL_NAMES);

const registerSchema = z.object({
  name: z.string().trim().min(1).max(80),
  email: z.string().trim().email().max(160),
  password: z.string().min(8).max(128),
});

const loginSchema = z.object({
  email: z.string().trim().email().max(160),
  password: z.string().min(1).max(128),
});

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

function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    createdAt: user.createdAt,
  };
}

export function createApp({
  store,
  model = null,
  llmStatus = null,
  emailStatus = { active: false, provider: "none", from: null },
  calendarStatus = { active: false, provider: "ics_only", calendarId: null, icsAvailable: true },
  callTool = callPreviewTool,
  executeAction = null,
  sessionSecret = randomBytes(32).toString("hex"),
  sessionTtlSeconds = 604800,
  cookieSecure = false,
  requireAuth = true,
  bodyLimit = "64kb",
  mcpTimeoutMs = 10000,
  rateLimitMax = 120,
  rateLimitWindowMs = 60000,
  trustProxy = false,
  staticDir = fileURLToPath(new URL("../dist/", import.meta.url)),
} = {}) {
  const app = express();
  const startedAt = Date.now();
  const resolvedLlm = llmStatus || { active: Boolean(model), provider: model ? "llm" : "offline", model: null };

  const dispatchTool = async (name, args) => {
    if (EXTERNAL_ACTION_TOOLS.has(name)) {
      if (!executeAction) {
        throw new Error(`Real action executor not configured for tool "${name}"`);
      }
      return executeAction(name, args);
    }
    return callTool(name, args, { timeoutMs: mcpTimeoutMs });
  };

  const guard = requireAuth ? requireAuthMiddleware : (req, res, next) => next();
  const currentUserId = (req) => (req.user?.id || null);

  app.disable("x-powered-by");
  if (trustProxy) app.set("trust proxy", 1);
  app.use(securityHeaders);
  app.use(requestId);
  app.use(express.json({ limit: bodyLimit }));
  app.use(attachSessionUser(sessionSecret));
  app.use("/api", createRateLimiter({ max: rateLimitMax, windowMs: rateLimitWindowMs }));

  const integrationsSummary = () => ({
    database: { active: store.mode === "mongodb", provider: store.mode },
    llm: resolvedLlm,
    email: emailStatus,
    calendar: calendarStatus,
    auth: { required: requireAuth, mode: "session_cookie_scrypt" },
  });

  // Public health & catalog endpoints
  app.get("/api/health", (req, res) => {
    res.json({
      status: "ok",
      version: "0.3.0",
      storeMode: store.mode,
      plannerMode: resolvedLlm.active ? "llm" : "offline",
      llmProvider: resolvedLlm.provider,
      authRequired: requireAuth,
      integrations: integrationsSummary(),
      uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
    });
  });

  app.get("/api/integrations", (req, res) => {
    res.json(integrationsSummary());
  });

  app.get("/api/tools", (req, res) => {
    if (req.query.format === "names") return res.json(TOOL_NAMES);
    const enriched = toolCatalog.map((tool) => {
      if (tool.requiresIntegration === "email") {
        return { ...tool, configured: Boolean(emailStatus.active), provider: emailStatus.provider };
      }
      if (tool.requiresIntegration === "calendar") {
        return { ...tool, configured: Boolean(calendarStatus.active), provider: calendarStatus.provider };
      }
      return { ...tool, configured: true, provider: "local-mcp" };
    });
    res.json(enriched);
  });

  app.get("/api/templates", (req, res) => res.json(promptTemplates));

  // Authentication endpoints
  app.get("/api/auth/me", (req, res) => {
    if (!req.user) return res.json({ user: null, authRequired: requireAuth });
    res.json({ user: req.user, authRequired: requireAuth });
  });

  app.post("/api/auth/register", route(async (req, res) => {
    const { name, email, password } = registerSchema.parse(req.body);
    const passwordHash = await hashPassword(password);
    const user = await store.createUser({
      id: randomUUID(),
      name,
      email: email.toLowerCase(),
      passwordHash,
      createdAt: new Date().toISOString(),
    });
    if (!user) {
      return res.status(409).json({ error: "An account with that email already exists", code: "EMAIL_EXISTS" });
    }
    const token = signSessionToken(user, sessionSecret, sessionTtlSeconds);
    res.setHeader("Set-Cookie", serializeSessionCookie(token, { secure: cookieSecure, maxAgeSeconds: sessionTtlSeconds }));
    res.status(201).json({ user: publicUser(user) });
  }));

  app.post("/api/auth/login", route(async (req, res) => {
    const { email, password } = loginSchema.parse(req.body);
    const user = await store.findUserByEmail(email.toLowerCase());
    const valid = user ? await verifyPassword(password, user.passwordHash) : false;
    if (!user || !valid) {
      return res.status(401).json({ error: "Invalid email or password", code: "INVALID_CREDENTIALS" });
    }
    const token = signSessionToken(user, sessionSecret, sessionTtlSeconds);
    res.setHeader("Set-Cookie", serializeSessionCookie(token, { secure: cookieSecure, maxAgeSeconds: sessionTtlSeconds }));
    res.json({ user: publicUser(user) });
  }));

  app.post("/api/auth/logout", (req, res) => {
    res.setHeader("Set-Cookie", serializeClearSessionCookie({ secure: cookieSecure }));
    res.json({ ok: true });
  });

  // Protected, per-user isolated endpoints
  app.get("/api/stats", guard, route(async (req, res) => {
    res.json(await store.stats(currentUserId(req)));
  }));

  app.get("/api/runs", guard, route(async (req, res) => {
    const rawStatus = typeof req.query.status === "string" ? req.query.status : "all";
    const status = rawStatus === "all" || RUN_STATUSES.includes(rawStatus) ? rawStatus : "all";
    const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 120) : "";
    const limit = Math.min(Math.max(1, Number(req.query.limit) || 30), 100);
    const offset = Math.max(0, Number(req.query.offset) || 0);
    res.json(await store.list({ limit, offset, status, q, userId: currentUserId(req) }));
  }));

  app.get("/api/runs/:id", guard, route(async (req, res) => {
    const run = await store.get(req.params.id, currentUserId(req));
    if (!run) return res.status(404).json({ error: "Run not found", code: "NOT_FOUND" });
    res.json(run);
  }));

  app.post("/api/runs", guard, route(async (req, res) => {
    const { instruction, allowed } = createRunSchema.parse(req.body);
    const uniqueAllowed = [...new Set(allowed)];
    const plan = await planRun(instruction, uniqueAllowed, model);
    const now = new Date().toISOString();
    const run = appendAudit(
      {
        id: randomUUID(),
        userId: currentUserId(req),
        instruction,
        allowed: uniqueAllowed,
        plan,
        status: "pending",
        plannerMode: resolvedLlm.active ? "llm" : "offline",
        plannerProvider: resolvedLlm.provider,
        createdAt: now,
        updatedAt: now,
        audit: [],
      },
      "created",
      resolvedLlm.active ? `Planned via ${resolvedLlm.provider} (${resolvedLlm.model})` : "Planned via offline heuristic planner"
    );
    await store.save(run);
    res.status(201).json(run);
  }));

  app.patch("/api/runs/:id", guard, route(async (req, res) => {
    const uid = currentUserId(req);
    const existing = await store.get(req.params.id, uid);
    if (!existing) return res.status(404).json({ error: "Run not found", code: "NOT_FOUND" });
    if (existing.status !== "pending") {
      return res.status(409).json({ error: "Only pending runs can be edited", code: "INVALID_STATE" });
    }
    const { plan } = updatePlanSchema.parse(req.body);
    const validated = validatePlan(plan, existing.allowed);
    const updated = await store.updatePlan(req.params.id, validated, uid);
    if (!updated) {
      return res.status(409).json({ error: "Run is no longer pending", code: "INVALID_STATE" });
    }
    res.json(updated);
  }));

  app.post("/api/runs/:id/approve", guard, route(async (req, res) => {
    if (req.body?.confirm !== true) {
      return res.status(400).json({ error: "Confirmation required", code: "CONFIRM_REQUIRED" });
    }
    const uid = currentUserId(req);
    const run = await store.claim(req.params.id, uid);
    if (!run) {
      return res.status(409).json({ error: "Run missing or not pending", code: "INVALID_STATE" });
    }
    let finalized;
    try {
      const continueOnError = Boolean(req.body?.continueOnError);
      const results = await executeApproved({ ...run, status: "approved" }, dispatchTool, { continueOnError });
      const hasFailure = results.some((r) => r.status === "failed");
      const hasRealAction = results.some((r) => r.result?.externalAction === true);
      finalized = appendAudit(
        {
          ...run,
          results,
          status: hasFailure ? "failed" : "completed",
          completedAt: new Date().toISOString(),
          ...(hasFailure ? { error: "One or more steps failed" } : {}),
        },
        hasFailure ? "failed" : "completed",
        `Executed ${results.length} step${results.length === 1 ? "" : "s"}${hasRealAction ? " (includes real external action)" : ""}`
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Execution failed";
      finalized = appendAudit({ ...run, status: "failed", error: msg }, "failed", msg);
    }
    await store.save(finalized);
    res.json(finalized);
  }));

  app.post("/api/runs/:id/reject", guard, route(async (req, res) => {
    const parsed = rejectSchema.parse(req.body);
    const rejected = await store.reject(req.params.id, parsed?.reason || "", currentUserId(req));
    if (!rejected) {
      return res.status(409).json({ error: "Run missing or not pending", code: "INVALID_STATE" });
    }
    res.json(rejected);
  }));

  app.delete("/api/runs/:id", guard, route(async (req, res) => {
    const outcome = await store.remove(req.params.id, currentUserId(req));
    if (!outcome.deleted) {
      const status = outcome.reason === "running" ? 409 : 404;
      const error = outcome.reason === "running" ? "Cannot delete a running task" : "Run not found";
      return res.status(status).json({ error, code: outcome.reason === "running" ? "INVALID_STATE" : "NOT_FOUND" });
    }
    res.json({ deleted: true, id: req.params.id });
  }));

  app.post("/api/runs/:id/retry", guard, route(async (req, res) => {
    const run = await store.prepareRetry(req.params.id, currentUserId(req));
    if (!run) {
      return res.status(409).json({ error: "Only failed runs can be retried", code: "INVALID_STATE" });
    }
    let finalized;
    try {
      const results = await executeApproved({ ...run, status: "approved" }, dispatchTool);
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

  app.post("/api/runs/:id/duplicate", guard, route(async (req, res) => {
    const uid = currentUserId(req);
    const source = await store.get(req.params.id, uid);
    if (!source) return res.status(404).json({ error: "Run not found", code: "NOT_FOUND" });
    const now = new Date().toISOString();
    const copy = appendAudit(
      {
        id: randomUUID(),
        userId: uid,
        instruction: source.instruction,
        allowed: [...source.allowed],
        plan: structuredClone(source.plan),
        status: "pending",
        plannerMode: source.plannerMode || "offline",
        plannerProvider: source.plannerProvider || "offline",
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

  app.get("/api/runs/:id/export", guard, route(async (req, res) => {
    const run = await store.get(req.params.id, currentUserId(req));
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

  app.get("/api/runs/:id/calendar.ics", guard, route(async (req, res) => {
    const run = await store.get(req.params.id, currentUserId(req));
    if (!run) return res.status(404).json({ error: "Run not found", code: "NOT_FOUND" });
    const eventStep = (run.plan || []).find((s) => s.tool === "draft_event" || s.tool === "create_event");
    if (!eventStep) {
      return res.status(404).json({ error: "No calendar event step in this run", code: "NOT_FOUND" });
    }
    const ics = buildIcsContent(eventStep.args, `${run.id}@agentflow`);
    res.setHeader("Content-Type", "text/calendar; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="agentflow-event-${run.id.slice(0, 8)}.ics"`);
    return res.send(ics);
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
    console.error(`[${req.id}] ${req.method} ${req.originalUrl} -> ${message}`);
    res.status(400).json({ error: message, code: "REQUEST_ERROR", requestId: req.id });
  });

  return app;
}
