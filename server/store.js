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
    async list({ limit = 30 } = {}) {
      return [...runs.values()]
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        .slice(0, limit)
        .map((r) => structuredClone(r));
    },
    async claim(id) {
      const run = runs.get(id);
      if (!run || run.status !== "pending") return null;
      const claimed = { ...structuredClone(run), status: "running" };
      runs.set(id, claimed);
      return structuredClone(claimed);
    },
    async close() {},
  };
}

export async function createMongoStore(mongoClient, dbName = "agentflow") {
  const collection = mongoClient.db(dbName).collection("runs");
  await collection.createIndex({ id: 1 }, { unique: true });
  await collection.createIndex({ createdAt: -1 });

  return {
    mode: "mongodb",
    async save(run) {
      await collection.replaceOne({ id: run.id }, run, { upsert: true });
      return structuredClone(run);
    },
    async get(id) {
      return collection.findOne({ id }, { projection: { _id: 0 } });
    },
    async list({ limit = 30 } = {}) {
      return collection
        .find({}, { projection: { _id: 0 } })
        .sort({ createdAt: -1 })
        .limit(limit)
        .toArray();
    },
    async claim(id) {
      return collection.findOneAndUpdate(
        { id, status: "pending" },
        { $set: { status: "running" } },
        { returnDocument: "after", projection: { _id: 0 } }
      );
    },
    async close() {
      await mongoClient.close();
    },
  };
}
