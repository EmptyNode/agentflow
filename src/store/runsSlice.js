import { createSlice, createAsyncThunk } from "@reduxjs/toolkit";
import { apiClient } from "../api/client.js";

export const fetchBootstrap = createAsyncThunk("runs/bootstrap", async () => {
  const [health, tools, templates, runs, stats] = await Promise.all([
    apiClient.getHealth(),
    apiClient.getTools(),
    apiClient.getTemplates(),
    apiClient.listRuns(),
    apiClient.getStats(),
  ]);
  return { health, tools, templates, runs, stats };
});

export const fetchRuns = createAsyncThunk("runs/fetchRuns", async (params) => {
  const [runs, stats] = await Promise.all([
    apiClient.listRuns(params),
    apiClient.getStats(),
  ]);
  return { runs, stats };
});

export const createRunThunk = createAsyncThunk("runs/create", async ({ instruction, allowed }) => {
  const run = await apiClient.createRun(instruction, allowed);
  const stats = await apiClient.getStats();
  return { run, stats };
});

export const approveRunThunk = createAsyncThunk("runs/approve", async ({ id, continueOnError }) => {
  const run = await apiClient.approveRun(id, continueOnError);
  const stats = await apiClient.getStats();
  return { run, stats };
});

export const rejectRunThunk = createAsyncThunk("runs/reject", async ({ id, reason }) => {
  const run = await apiClient.rejectRun(id, reason);
  const stats = await apiClient.getStats();
  return { run, stats };
});

export const updatePlanThunk = createAsyncThunk("runs/updatePlan", async ({ id, plan }) => {
  const run = await apiClient.updatePlan(id, plan);
  return { run };
});

export const retryRunThunk = createAsyncThunk("runs/retry", async (id) => {
  const run = await apiClient.retryRun(id);
  const stats = await apiClient.getStats();
  return { run, stats };
});

export const duplicateRunThunk = createAsyncThunk("runs/duplicate", async (id) => {
  const run = await apiClient.duplicateRun(id);
  const stats = await apiClient.getStats();
  return { run, stats };
});

export const deleteRunThunk = createAsyncThunk("runs/delete", async (id) => {
  await apiClient.deleteRun(id);
  const stats = await apiClient.getStats();
  return { id, stats };
});

const upsertRun = (items, run) => [run, ...items.filter((r) => r.id !== run.id)];

const runsSlice = createSlice({
  name: "runs",
  initialState: {
    items: [],
    tools: [],
    templates: [],
    health: null,
    stats: { total: 0, byStatus: {}, toolCounts: {}, avgStepDurationMs: 0 },
    filterStatus: "all",
    search: "",
    busy: false,
    loading: true,
    toast: null,
  },
  reducers: {
    setFilterStatus: (state, action) => {
      state.filterStatus = action.payload;
    },
    setSearch: (state, action) => {
      state.search = action.payload;
    },
    clearToast: (state) => {
      state.toast = null;
    },
    setToast: (state, action) => {
      state.toast = action.payload;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchBootstrap.pending, (state) => {
        state.loading = true;
      })
      .addCase(fetchBootstrap.fulfilled, (state, action) => {
        state.loading = false;
        state.health = action.payload.health;
        state.tools = action.payload.tools;
        state.templates = action.payload.templates;
        state.items = action.payload.runs;
        state.stats = action.payload.stats;
      })
      .addCase(fetchBootstrap.rejected, (state, action) => {
        state.loading = false;
        state.toast = { kind: "error", message: action.error.message || "Failed to load dashboard" };
      })
      .addCase(fetchRuns.fulfilled, (state, action) => {
        state.items = action.payload.runs;
        state.stats = action.payload.stats;
      })
      .addCase(createRunThunk.fulfilled, (state, action) => {
        state.items = upsertRun(state.items, action.payload.run);
        state.stats = action.payload.stats;
        state.toast = { kind: "success", message: "Plan generated and awaiting approval." };
      })
      .addCase(approveRunThunk.fulfilled, (state, action) => {
        state.items = upsertRun(state.items, action.payload.run);
        state.stats = action.payload.stats;
        state.toast = {
          kind: action.payload.run.status === "completed" ? "success" : "error",
          message: action.payload.run.status === "completed"
            ? "Preview run completed safely."
            : "Preview execution failed; check step details.",
        };
      })
      .addCase(rejectRunThunk.fulfilled, (state, action) => {
        state.items = upsertRun(state.items, action.payload.run);
        state.stats = action.payload.stats;
        state.toast = { kind: "info", message: "Run rejected." };
      })
      .addCase(updatePlanThunk.fulfilled, (state, action) => {
        state.items = upsertRun(state.items, action.payload.run);
        state.toast = { kind: "success", message: "Plan steps updated." };
      })
      .addCase(retryRunThunk.fulfilled, (state, action) => {
        state.items = upsertRun(state.items, action.payload.run);
        state.stats = action.payload.stats;
        state.toast = {
          kind: action.payload.run.status === "completed" ? "success" : "error",
          message: action.payload.run.status === "completed" ? "Retry succeeded." : "Retry failed.",
        };
      })
      .addCase(duplicateRunThunk.fulfilled, (state, action) => {
        state.items = upsertRun(state.items, action.payload.run);
        state.stats = action.payload.stats;
        state.toast = { kind: "success", message: "Cloned into a new pending run." };
      })
      .addCase(deleteRunThunk.fulfilled, (state, action) => {
        state.items = state.items.filter((r) => r.id !== action.payload.id);
        state.stats = action.payload.stats;
        state.toast = { kind: "info", message: "Run deleted." };
      })
      .addMatcher(
        (action) => action.type.startsWith("runs/") && action.type.endsWith("/pending") && action.type !== "runs/fetchRuns/pending",
        (state) => {
          state.busy = true;
        }
      )
      .addMatcher(
        (action) => action.type.startsWith("runs/") && (action.type.endsWith("/fulfilled") || action.type.endsWith("/rejected")) && !action.type.startsWith("runs/fetchRuns/"),
        (state, action) => {
          state.busy = false;
          if (action.type.endsWith("/rejected") && action.type !== "runs/bootstrap/rejected") {
            state.toast = { kind: "error", message: action.error?.message || "Action failed" };
          }
        }
      );
  },
});

export const { setFilterStatus, setSearch, clearToast, setToast } = runsSlice.actions;
export default runsSlice.reducer;
