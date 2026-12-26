import React, { useState } from "react";
import { apiClient } from "../api/client.js";
import { formatRelativeTime } from "../utils/format.js";
import { copyText } from "../utils/clipboard.js";
import { PreviewResult } from "./PreviewResult.jsx";
import { AuditTimeline } from "./AuditTimeline.jsx";
import { PlanEditor } from "./PlanEditor.jsx";

export function RunCard({
  run,
  busy,
  onApprove,
  onRequestReject,
  onSavePlan,
  onRetry,
  onDuplicate,
  onRequestDelete,
  onCopied,
}) {
  const [editing, setEditing] = useState(false);
  const [showRaw, setShowRaw] = useState(false);

  const hasCalendarStep = (run.plan || []).some((s) => s.tool === "draft_event" || s.tool === "create_event");
  const hasRealAction = (run.plan || []).some((s) => s.tool === "send_email" || s.tool === "create_event");

  const handleSave = async (nextPlan) => {
    const ok = await onSavePlan(run.id, nextPlan);
    if (ok) setEditing(false);
  };

  const handleCopy = async () => {
    try {
      await copyText(run.plan);
      onCopied?.("Plan JSON copied to clipboard.");
    } catch {
      onCopied?.("Unable to access clipboard.", "error");
    }
  };

  return (
    <article className="run-card">
      <div className="run-head">
        <div className="meta-row">
          <span className={`badge badge-${run.status}`}>{run.status}</span>
          <span className="pill">{run.plannerProvider || run.plannerMode || "offline"}</span>
          {hasRealAction && <span className="pill pill-real">real action</span>}
          {run.retryCount > 0 && <span className="pill">retries: {run.retryCount}</span>}
          <span className="field-hint">{formatRelativeTime(run.createdAt)}</span>
        </div>
        <span className="run-id" title={run.id}>{run.id.slice(0, 8)}</span>
      </div>

      <p className="run-instruction">{run.instruction}</p>

      <div className="section-label-row">
        <span className="field-hint">Planned steps ({run.plan?.length || 0})</span>
        <div className="meta-row">
          <button type="button" className="link-btn" onClick={handleCopy}>Copy JSON</button>
          <button type="button" className="link-btn" onClick={() => setShowRaw((v) => !v)}>
            {showRaw ? "Hide full JSON" : "Show full JSON"}
          </button>
        </div>
      </div>

      {editing ? (
        <PlanEditor
          plan={run.plan}
          busy={busy}
          onSave={handleSave}
          onCancel={() => setEditing(false)}
        />
      ) : (
        <pre>{JSON.stringify(run.plan, null, 2)}</pre>
      )}

      {showRaw && (
        <pre className="raw-json">{JSON.stringify(run, null, 2)}</pre>
      )}

      {run.error && <p className="error-text" role="alert">{run.error}</p>}
      {run.rejectionReason && (
        <p className="field-hint"><strong>Rejection reason:</strong> {run.rejectionReason}</p>
      )}

      {Array.isArray(run.results) && run.results.length > 0 && (
        <div className="results-stack">
          {run.results.map((item, idx) => (
            <PreviewResult key={`${item.tool}-${idx}`} item={item} />
          ))}
        </div>
      )}

      <div className="action-row">
        {run.status === "pending" && !editing && (
          <>
            <button type="button" disabled={busy} onClick={() => onApprove(run.id)}>
              {hasRealAction ? "Approve & execute" : "Approve preview"}
            </button>
            <button type="button" className="btn-ghost" disabled={busy} onClick={() => setEditing(true)}>
              Edit plan
            </button>
            <button type="button" className="btn-danger-outline" disabled={busy} onClick={() => onRequestReject(run)}>
              Reject
            </button>
          </>
        )}
        {run.status === "failed" && (
          <button type="button" disabled={busy} onClick={() => onRetry(run.id)}>
            Retry
          </button>
        )}
        <button type="button" className="btn-ghost" disabled={busy} onClick={() => onDuplicate(run.id)}>
          Clone
        </button>
        {hasCalendarStep && (
          <a className="btn-link" href={apiClient.calendarIcsUrl(run.id)}>Download .ics</a>
        )}
        <a className="btn-link" href={apiClient.exportRunUrl(run.id, "json")}>JSON</a>
        <a className="btn-link" href={apiClient.exportRunUrl(run.id, "markdown")}>Markdown</a>
        {run.status !== "running" && (
          <button type="button" className="btn-danger-outline" disabled={busy} onClick={() => onRequestDelete(run)}>
            Delete
          </button>
        )}
      </div>

      <AuditTimeline audit={run.audit} />
    </article>
  );
}
