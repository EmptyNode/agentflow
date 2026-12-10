import React, { useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import {
  fetchBootstrap,
  fetchRuns,
  createRunThunk,
  approveRunThunk,
  rejectRunThunk,
  updatePlanThunk,
  retryRunThunk,
  duplicateRunThunk,
  deleteRunThunk,
  setFilterStatus,
  setSearch,
  clearToast,
  setToast,
} from "./store/runsSlice.js";
import { downloadTextFile } from "./utils/format.js";
import { Header } from "./components/Header.jsx";
import { StatsBar } from "./components/StatsBar.jsx";
import { TaskForm } from "./components/TaskForm.jsx";
import { FilterBar } from "./components/FilterBar.jsx";
import { RunCard } from "./components/RunCard.jsx";
import { EmptyState } from "./components/EmptyState.jsx";
import { ConfirmModal } from "./components/ConfirmModal.jsx";
import { Toast } from "./components/Toast.jsx";

export function App() {
  const dispatch = useDispatch();
  const { items, tools, templates, health, stats, filterStatus, search, busy, loading, toast } =
    useSelector((s) => s.runs);

  const [theme, setTheme] = useState(() => localStorage.getItem("agentflow-theme") || "dark");
  const [modal, setModal] = useState(null);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("agentflow-theme", theme);
  }, [theme]);

  useEffect(() => {
    dispatch(fetchBootstrap());
  }, [dispatch]);

  useEffect(() => {
    const timer = setTimeout(() => {
      dispatch(fetchRuns({ status: filterStatus, q: search.trim() }));
    }, 180);
    return () => clearTimeout(timer);
  }, [dispatch, filterStatus, search]);

  const handleSavePlan = async (id, plan) => {
    const action = await dispatch(updatePlanThunk({ id, plan }));
    return updatePlanThunk.fulfilled.match(action);
  };

  const handleConfirmModal = async (reason) => {
    if (!modal) return;
    if (modal.type === "reject") {
      await dispatch(rejectRunThunk({ id: modal.run.id, reason }));
    } else if (modal.type === "delete") {
      await dispatch(deleteRunThunk(modal.run.id));
    }
    setModal(null);
  };

  const handleExportAll = () => {
    const stamp = new Date().toISOString().slice(0, 10);
    const payload = JSON.stringify({ exportedAt: new Date().toISOString(), count: items.length, runs: items }, null, 2);
    downloadTextFile(`agentflow-runs-${stamp}.json`, payload, "application/json");
    dispatch(setToast({ kind: "success", message: `Exported ${items.length} run${items.length === 1 ? "" : "s"}.` }));
  };

  const filtered = filterStatus !== "all" || search.trim().length > 0;

  return (
    <main>
      <Header
        health={health}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
      />

      <StatsBar stats={stats} />

      <TaskForm
        tools={tools}
        templates={templates}
        busy={busy}
        onSubmit={(payload) => dispatch(createRunThunk(payload))}
      />

      <section aria-label="Run history">
        <div className="history-head">
          <h2>Run history</h2>
        </div>

        <FilterBar
          status={filterStatus}
          search={search}
          count={items.length}
          onStatusChange={(value) => dispatch(setFilterStatus(value))}
          onSearchChange={(value) => dispatch(setSearch(value))}
          onExportAll={handleExportAll}
        />

        {loading && <p className="field-hint">Loading runs...</p>}
        {!loading && items.length === 0 && (
          <EmptyState
            filtered={filtered}
            onResetFilter={() => {
              dispatch(setFilterStatus("all"));
              dispatch(setSearch(""));
            }}
          />
        )}

        {items.map((run) => (
          <RunCard
            key={run.id}
            run={run}
            busy={busy}
            onApprove={(id) => dispatch(approveRunThunk({ id }))}
            onRequestReject={(r) => setModal({ type: "reject", run: r })}
            onSavePlan={handleSavePlan}
            onRetry={(id) => dispatch(retryRunThunk(id))}
            onDuplicate={(id) => dispatch(duplicateRunThunk(id))}
            onRequestDelete={(r) => setModal({ type: "delete", run: r })}
            onCopied={(message, kind = "success") => dispatch(setToast({ kind, message }))}
          />
        ))}
      </section>

      <ConfirmModal
        open={Boolean(modal)}
        title={modal?.type === "delete" ? "Delete run?" : "Reject pending run?"}
        message={
          modal?.type === "delete"
            ? "This removes the run from local storage permanently."
            : "Rejected runs will not be executed. You can optionally record a reason."
        }
        confirmLabel={modal?.type === "delete" ? "Delete" : "Reject run"}
        destructive
        withReason={modal?.type === "reject"}
        onConfirm={handleConfirmModal}
        onCancel={() => setModal(null)}
      />

      <Toast toast={toast} onDismiss={() => dispatch(clearToast())} />
    </main>
  );
}
