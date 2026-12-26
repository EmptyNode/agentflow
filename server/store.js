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

function matchesQuery(run, status, q, userId) {
  if (userId !== undefined && userId !== null && run.userId !== userId) return false;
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

function matchesOwner(run, userId) {
  if (userId === undefined || userId === null) return true;
  return run.userId === userId;
}

export function createMemoryStore() {
  const runs = new Map();
  const users = new Map();
  const usersByEmail = new Map();

  return {
    mode: "memory",
    async createUser(user) {
      const email = String(user.email || "").trim().toLowerCase();
      if (usersByEmail.has(email)) return null;
      const record = structuredClone({ ...user, email });
      users.set(record.id, record);
      usersByEmail.set(email, record.id);
      return structuredClone(record);
    },
    async findUserByEmail(email) {
      const id = usersByEmail.get(String(email || "").trim().toLowerCase());
      if (!id) return null;
      const found = users.get(id);
      return found ? structuredClone(found) : null;
    },
    async findUserById(id) {
      const found = users.get(id);
      return found ? structuredClone(found) : null;
    },
    async save(run) {
      runs.set(run.id, structuredClone(run));
      return structuredClone(run);
    },
    async get(id, userId = null) {
      const found = runs.get(id);
      if (!found || !matchesOwner(found, userId)) return null;
      return structuredClone(found);
    },
    async list({ limit = 30, offset = 0, status = "all", q = "", userId = null } = {}) {
      const safeLimit = Math.min(Math.max(1, Number(limit) || 30), 100);
      const safeOffset = Math.max(0, Number(offset) || 0);
      return [...runs.values()]
        .filter((r) => matchesQuery(r, status, q, userId))
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        .slice(safeOffset, safeOffset + safeLimit)
        .map((r) => structuredClone(r));
    },
    async stats(userId = null) {
      const scoped = [...runs.values()].filter((r) => matchesOwner(r, userId));
      return summarizeRuns(scoped);
    },
    async claim(id, userId = null) {
      const run = runs.get(id);
      if (!run || !matchesOwner(run, userId) || run.status !== "pending") return null;
      const now = new Date().toISOString();
      const claimed = appendAudit(
        { ...structuredClone(run), status: "running", approvedAt: now },
        "approved",
        "Claimed for execution"
      );
      runs.set(id, claimed);
      return structuredClone(claimed);
    },
    async prepareRetry(id, userId = null) {
      const run = runs.get(id);
      if (!run || !matchesOwner(run, userId) || run.status !== "failed") return null;
      const next = structuredClone(run);
      delete next.error;
      delete next.results;
      next.status = "running";
      next.retryCount = (next.retryCount || 0) + 1;
      const retried = appendAudit(next, "retried", `Retry attempt #${next.retryCount}`);
      runs.set(id, retried);
      return structuredClone(retried);
    },
    async reject(id, reason = "", userId = null) {
      const run = runs.get(id);
      if (!run || !matchesOwner(run, userId) || run.status !== "pending") return null;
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
    async updatePlan(id, plan, userId = null) {
      const run = runs.get(id);
      if (!run || !matchesOwner(run, userId) || run.status !== "pending") return null;
      const updated = appendAudit(
        { ...structuredClone(run), plan: structuredClone(plan) },
        "plan_edited",
        `Updated ${plan.length} step${plan.length === 1 ? "" : "s"}`
      );
      runs.set(id, updated);
      return structuredClone(updated);
    },
    async remove(id, userId = null) {
      const run = runs.get(id);
      if (!run || !matchesOwner(run, userId)) return { deleted: false, reason: "missing" };
      if (run.status === "running") return { deleted: false, reason: "running" };
      runs.delete(id);
      return { deleted: true };
    },
    async close() {},
  };
}

export async function createMongoStore(mongoClient, dbName = "agentflow") {
  const db = mongoClient.db(dbName);
  const collection = db.collection("runs");
  const usersCollection = db.collection("users");
  await collection.createIndex({ id: 1 }, { unique: true });
  await collection.createIndex({ userId: 1, createdAt: -1 });
  await collection.createIndex({ userId: 1, status: 1, createdAt: -1 });
  await usersCollection.createIndex({ id: 1 }, { unique: true });
  await usersCollection.createIndex({ email: 1 }, { unique: true });

  const ownerFilter = (id, userId) => (userId ? { id, userId } : { id });

  return {
    mode: "mongodb",
    async createUser(user) {
      const email = String(user.email || "").trim().toLowerCase();
      const record = { ...user, email };
      try {
        await usersCollection.insertOne(record);
        const { _id, ...clean } = record;
        return clean;
      } catch (err) {
        if (err?.code === 11000) return null;
        throw err;
      }
    },
    async findUserByEmail(email) {
      return usersCollection.findOne({ email: String(email || "").trim().toLowerCase() }, { projection: { _id: 0 } });
    },
    async findUserById(id) {
      return usersCollection.findOne({ id }, { projection: { _id: 0 } });
    },
    async save(run) {
      await collection.replaceOne({ id: run.id }, run, { upsert: true });
      return structuredClone(run);
    },
    async get(id, userId = null) {
      return collection.findOne(ownerFilter(id, userId), { projection: { _id: 0 } });
    },
    async list({ limit = 30, offset = 0, status = "all", q = "", userId = null } = {}) {
      const safeLimit = Math.min(Math.max(1, Number(limit) || 30), 100);
      const safeOffset = Math.max(0, Number(offset) || 0);
      const filter = {};
      if (userId) filter.userId = userId;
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
    async stats(userId = null) {
      const filter = userId ? { userId } : {};
      const all = await collection.find(filter, { projection: { _id: 0, status: 1, plan: 1, results: 1 } }).toArray();
      return summarizeRuns(all);
    },
    async claim(id, userId = null) {
      const now = new Date().toISOString();
      return collection.findOneAndUpdate(
        { ...ownerFilter(id, userId), status: "pending" },
        {
          $set: { status: "running", approvedAt: now, updatedAt: now },
          $push: { audit: { action: "approved", at: now, detail: "Claimed for execution" } },
        },
        { returnDocument: "after", projection: { _id: 0 } }
      );
    },
    async prepareRetry(id, userId = null) {
      const now = new Date().toISOString();
      return collection.findOneAndUpdate(
        { ...ownerFilter(id, userId), status: "failed" },
        {
          $set: { status: "running", updatedAt: now },
          $unset: { error: "", results: "" },
          $inc: { retryCount: 1 },
          $push: { audit: { action: "retried", at: now, detail: "Retry requested" } },
        },
        { returnDocument: "after", projection: { _id: 0 } }
      );
    },
    async reject(id, reason = "", userId = null) {
      const now = new Date().toISOString();
      const cleanReason = String(reason || "").trim().slice(0, 300);
      const setFields = { status: "rejected", rejectedAt: now, updatedAt: now };
      if (cleanReason) setFields.rejectionReason = cleanReason;
      return collection.findOneAndUpdate(
        { ...ownerFilter(id, userId), status: "pending" },
        {
          $set: setFields,
          $push: { audit: { action: "rejected", at: now, detail: cleanReason || "Rejected by reviewer" } },
        },
        { returnDocument: "after", projection: { _id: 0 } }
      );
    },
    async updatePlan(id, plan, userId = null) {
      const now = new Date().toISOString();
      return collection.findOneAndUpdate(
        { ...ownerFilter(id, userId), status: "pending" },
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
    async remove(id, userId = null) {
      const existing = await collection.findOne(ownerFilter(id, userId), { projection: { status: 1 } });
      if (!existing) return { deleted: false, reason: "missing" };
      if (existing.status === "running") return { deleted: false, reason: "running" };
      const res = await collection.deleteOne({ ...ownerFilter(id, userId), status: { $ne: "running" } });
      return res.deletedCount === 1 ? { deleted: true } : { deleted: false, reason: "running" };
    },
    async close() {
      await mongoClient.close();
    },
  };
}
