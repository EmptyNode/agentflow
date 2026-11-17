import React from "react";

export function EmptyState({ filtered, onResetFilter }) {
  return (
    <div className="empty-state">
      <h3>{filtered ? "No runs match your filter" : "No runs yet"}</h3>
      <p>
        {filtered
          ? "Try clearing the search query or switching to another status tab."
          : "Submit a task or pick a quick template above to generate your first approval-first preview plan."}
      </p>
      {filtered && (
        <button type="button" className="btn-ghost" onClick={onResetFilter}>
          Reset filters
        </button>
      )}
    </div>
  );
}
