import React from "react";

export function StatsBar({ stats }) {
  const byStatus = stats?.byStatus || {};
  const cards = [
    { label: "Total runs", value: stats?.total ?? 0, tone: "neutral" },
    { label: "Pending", value: byStatus.pending ?? 0, tone: "warning" },
    { label: "Completed", value: byStatus.completed ?? 0, tone: "success" },
    { label: "Failed", value: byStatus.failed ?? 0, tone: "danger" },
    { label: "Rejected", value: byStatus.rejected ?? 0, tone: "muted" },
    { label: "Avg step", value: `${stats?.avgStepDurationMs ?? 0}ms`, tone: "info" },
  ];

  return (
    <section className="stats-grid" aria-label="Run statistics">
      {cards.map((card) => (
        <div key={card.label} className={`stat-card stat-${card.tone}`}>
          <span className="stat-label">{card.label}</span>
          <strong className="stat-value">{card.value}</strong>
        </div>
      ))}
    </section>
  );
}
