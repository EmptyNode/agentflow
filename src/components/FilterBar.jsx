import React from "react";

const TABS = [
  { id: "all", label: "All" },
  { id: "pending", label: "Pending" },
  { id: "completed", label: "Completed" },
  { id: "failed", label: "Failed" },
  { id: "rejected", label: "Rejected" },
];

export function FilterBar({ status, search, onStatusChange, onSearchChange, count, onExportAll }) {
  return (
    <div className="filter-bar">
      <div className="tab-group" role="tablist" aria-label="Filter runs by status">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={status === tab.id}
            className={`tab ${status === tab.id ? "tab-active" : ""}`}
            onClick={() => onStatusChange(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div className="filter-right">
        <input
          type="search"
          aria-label="Search runs"
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Search runs or tools..."
        />
        <span className="field-hint nowrap">{count} shown</span>
        {count > 0 && (
          <button type="button" className="btn-ghost" onClick={onExportAll}>
            Export JSON
          </button>
        )}
      </div>
    </div>
  );
}
