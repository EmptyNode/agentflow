import React from "react";
import { formatTimestamp } from "../utils/format.js";

export function AuditTimeline({ audit }) {
  if (!Array.isArray(audit) || audit.length === 0) return null;

  return (
    <details className="audit-details">
      <summary>Audit trail ({audit.length} events)</summary>
      <ol className="audit-timeline">
        {audit.map((entry, idx) => (
          <li key={`${entry.action}-${entry.at}-${idx}`}>
            <span className="audit-action">{entry.action}</span>
            <span className="audit-time">{formatTimestamp(entry.at)}</span>
            {entry.detail && <p className="audit-detail">{entry.detail}</p>}
          </li>
        ))}
      </ol>
    </details>
  );
}
