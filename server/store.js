export const RUN_STATUSES = Object.freeze(["pending", "running", "completed", "failed", "rejected"]);

export function appendAudit(run, action, detail = null) {
  const now = new Date().toISOString();
  const entry = detail ? { action, at: now, detail } : { action, at: now };
  return {
    ...run,
    updatedAt: now,
    audit: [...(Array.isArray(run.audit) ? run.audit : []), entry],
  };
}

export function summarizeRuns(runs) {
  const byStatus = { pending: 0, running: 0, completed: 0, failed: 0, rejected: 0 };
  const toolCounts = {};
  let durationSum = 0;
  let durationCount = 0;

  for (const run of runs) {
    if (Object.hasOwn(byStatus, run.status)) byStatus[run.status]++;
    for (const step of run.plan || []) {
      toolCounts[step.tool] = (toolCounts[step.tool] || 0) + 1;
    }
    for (const res of run.results || []) {
      if (typeof res.durationMs === "number") {
        durationSum += res.durationMs;
        durationCount++;
      }
    }
  }

  return {
    total: runs.length,
    byStatus,
    toolCounts,
    avgStepDurationMs: durationCount > 0 ? Math.round(durationSum / durationCount) : 0,
  };
}

function matchesQuery(run, status, q) {
  if (status && status !== "all" && run.status !== status) return false;
  if (q) {
    const needle = q.toLowerCase();
    const inInstruction = String(run.instruction || "").toLowerCase().includes(needle);
    const inTools = Array.isArray(run.plan) && run.plan.some((s) => String(s.tool).toLowerCase().includes(needle));
    const inId = String(run.id || "").toLowerCase().includes(needle);
    if (!inInstruction && !inTools && !inId) return false;
  }
  return true;
}

export function createMemoryStore() {
  const runs = new Map();

  return {
    mode: "memory",
    async save(run) {
      runs.set(run.id, structuredClone(run));
      return structuredClone(run);
    },
    async get(id) {
      const found = runs.get(id);
      return found ? structuredClone(found) : null;
    },
    async list({ limit = 30, offset = 0, status = "all", q = "" } = {}) {
      const safeLimit = Math.min(Math.max(1, Number(limit) || 30), 100);
      const safeOffset = Math.max(0, Number(offset) || 0);
      return [...runs.values()]
        .filter((r) => matchesQuery(r, status, q))
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        .slice(safeOffset, safeOffset + safeLimit)
        .map((r) => structuredClone(r));
    },
    async stats() {
      return summarizeRuns([...runs.values()]);
    },
    async claim(id) {
      const run = runs.get(id);
      if (!run || run.status !== "pending") return null;
      const now = new Date().toISOString();
      const claimed = appendAudit(
        { ...structuredClone(run), status: "running", approvedAt: now },
        "approved",
        "Claimed for preview execution"
      );
      runs.set(id, claimed);
      return structuredClone(claimed);
    },
    async prepareRetry(id) {
      const run = runs.get(id);
      if (!run || run.status !== "failed") return null;
      const next = structuredClone(run);
      delete next.error;
      delete next.results;
      next.status = "running";
      next.retryCount = (next.retryCount || 0) + 1;
      const retried = appendAudit(next, "retried", `Retry attempt #${next.retryCount}`);
      runs.set(id, retried);
      return structuredClone(retried);
    },
    async reject(id, reason = "") {
      const run = runs.get(id);
      if (!run || run.status !== "pending") return null;
      const now = new Date().toISOString();
      const cleanReason = String(reason || "").trim().slice(0, 300);
      const rejected = appendAudit(
        {
          ...structuredClone(run),
          status: "rejected",
          rejectedAt: now,
          ...(cleanReason ? { rejectionReason: cleanReason } : {}),
        },
        "rejected",
        cleanReason || "Rejected by reviewer"
      );
      runs.set(id, rejected);
      return structuredClone(rejected);
    },
    async updatePlan(id, plan) {
      const run = runs.get(id);
      if (!run || run.status !== "pending") return null;
      const updated = appendAudit(
        { ...structuredClone(run), plan: structuredClone(plan) },
        "plan_edited",
        `Updated ${plan.length} step${plan.length === 1 ? "" : "s"}`
      );
      runs.set(id, updated);
      return structuredClone(updated);
    },
    async remove(id) {
      const run = runs.get(id);
      if (!run) return { deleted: false, reason: "missing" };
      if (run.status === "running") return { deleted: false, reason: "running" };
      runs.delete(id);
      return { deleted: true };
    },
    async close() {},
  };
}

export async function createMongoStore(mongoClient, dbName = "agentflow") {
  const collection = mongoClient.db(dbName).collection("runs");
  await collection.createIndex({ id: 1 }, { unique: true });
  await collection.createIndex({ createdAt: -1 });
  await collection.createIndex({ status: 1, createdAt: -1 });

  return {
    mode: "mongodb",
    async save(run) {
      await collection.replaceOne({ id: run.id }, run, { upsert: true });
      return structuredClone(run);
    },
    async get(id) {
      return collection.findOne({ id }, { projection: { _id: 0 } });
    },
    async list({ limit = 30, offset = 0, status = "all", q = "" } = {}) {
      const safeLimit = Math.min(Math.max(1, Number(limit) || 30), 100);
      const safeOffset = Math.max(0, Number(offset) || 0);
      const filter = {};
      if (status && status !== "all") filter.status = status;
      if (q) {
        const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const re = new RegExp(escaped, "i");
        filter.$or = [{ instruction: re }, { id: re }, { "plan.tool": re }];
      }
      return collection
        .find(filter, { projection: { _id: 0 } })
        .sort({ createdAt: -1 })
        .skip(safeOffset)
        .limit(safeLimit)
        .toArray();
    },
    async stats() {
      const all = await collection.find({}, { projection: { _id: 0, status: 1, plan: 1, results: 1 } }).toArray();
      return summarizeRuns(all);
    },
    async claim(id) {
      const now = new Date().toISOString();
      return collection.findOneAndUpdate(
        { id, status: "pending" },
        {
          $set: { status: "running", approvedAt: now, updatedAt: now },
          $push: { audit: { action: "approved", at: now, detail: "Claimed for preview execution" } },
        },
        { returnDocument: "after", projection: { _id: 0 } }
      );
    },
    async prepareRetry(id) {
      const now = new Date().toISOString();
      const updated = await collection.findOneAndUpdate(
        { id, status: "failed" },
        {
          $set: { status: "running", updatedAt: now },
          $unset: { error: "", results: "" },
          $inc: { retryCount: 1 },
          $push: { audit: { action: "retried", at: now, detail: "Retry requested" } },
        },
        { returnDocument: "after", projection: { _id: 0 } }
      );
      return updated;
    },
    async reject(id, reason = "") {
      const now = new Date().toISOString();
      const cleanReason = String(reason || "").trim().slice(0, 300);
      const setFields = { status: "rejected", rejectedAt: now, updatedAt: now };
      if (cleanReason) setFields.rejectionReason = cleanReason;
      return collection.findOneAndUpdate(
        { id, status: "pending" },
        {
          $set: setFields,
          $push: { audit: { action: "rejected", at: now, detail: cleanReason || "Rejected by reviewer" } },
        },
        { returnDocument: "after", projection: { _id: 0 } }
      );
    },
    async updatePlan(id, plan) {
      const now = new Date().toISOString();
      return collection.findOneAndUpdate(
        { id, status: "pending" },
        {
          $set: { plan, updatedAt: now },
          $push: {
            audit: {
              action: "plan_edited",
              at: now,
              detail: `Updated ${plan.length} step${plan.length === 1 ? "" : "s"}`,
            },
          },
        },
        { returnDocument: "after", projection: { _id: 0 } }
      );
    },
    async remove(id) {
      const existing = await collection.findOne({ id }, { projection: { status: 1 } });
      if (!existing) return { deleted: false, reason: "missing" };
      if (existing.status === "running") return { deleted: false, reason: "running" };
      const res = await collection.deleteOne({ id, status: { $ne: "running" } });
      return res.deletedCount === 1 ? { deleted: true } : { deleted: false, reason: "running" };
    },
    async close() {
      await mongoClient.close();
    },
  };
}
