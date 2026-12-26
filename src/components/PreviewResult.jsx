import React from "react";
import { formatTimestamp, formatToolLabel } from "../utils/format.js";

export function PreviewResult({ item }) {
  const { tool, status = "completed", durationMs, result, error } = item;

  if (status === "failed" || error) {
    return (
      <div className="preview-card preview-failed">
        <div className="preview-head">
          <strong>{formatToolLabel(tool)}</strong>
          <span className="badge badge-failed">failed</span>
        </div>
        <p className="error-text">{error || "Step failed during execution."}</p>
      </div>
    );
  }

  const isReal = Boolean(result?.externalAction);

  return (
    <div className="preview-card">
      <div className="preview-head">
        <strong>{formatToolLabel(tool)}</strong>
        <span className="meta-row">
          {typeof durationMs === "number" && <span className="pill">{durationMs}ms</span>}
          <span className={`badge ${isReal ? "badge-real" : "badge-completed"}`}>
            {isReal ? "executed" : "preview"}
          </span>
        </span>
      </div>

      {tool === "summarize_text" && result?.summary && (
        <div className="preview-body">
          <p>{result.summary}</p>
          <div className="meta-row">
            <span className="pill">{result.wordCount} words</span>
            <span className="pill">{result.sentenceCount} sentences</span>
            <span className="pill">~{result.readingTimeSeconds}s read</span>
            {result.truncated && <span className="pill pill-warn">truncated</span>}
          </div>
        </div>
      )}

      {tool === "draft_email" && result?.draft && (
        <div className="preview-body">
          <p><strong>To:</strong> {result.draft.recipient}</p>
          <p><strong>Subject:</strong> {result.draft.subject}</p>
          <p className="pre-line">{result.draft.body}</p>
        </div>
      )}

      {tool === "send_email" && result?.sent && (
        <div className="preview-body">
          <p><strong>Delivered via:</strong> {result.provider}</p>
          <p><strong>To:</strong> {result.recipient}</p>
          <p><strong>Subject:</strong> {result.subject}</p>
          {result.messageId && <p className="field-hint">Message ID: {result.messageId}</p>}
          {result.sentAt && <p className="field-hint">Sent: {formatTimestamp(result.sentAt)}</p>}
        </div>
      )}

      {tool === "draft_event" && result?.draft && (
        <div className="preview-body">
          <p><strong>Title:</strong> {result.draft.title}</p>
          <p><strong>Start:</strong> {formatTimestamp(result.draft.start)}</p>
          <p><strong>End:</strong> {formatTimestamp(result.draft.end)}</p>
          <div className="meta-row">
            {result.durationLabel && <span className="pill">Duration: {result.durationLabel}</span>}
            <span className="pill">.ics ready</span>
          </div>
        </div>
      )}

      {tool === "create_event" && result?.created && (
        <div className="preview-body">
          <p><strong>Created in Google Calendar:</strong> {result.title}</p>
          <p><strong>Start:</strong> {formatTimestamp(result.start)}</p>
          <p><strong>End:</strong> {formatTimestamp(result.end)}</p>
          <div className="meta-row">
            {result.eventId && <span className="pill">ID: {result.eventId.slice(0, 12)}</span>}
            {result.htmlLink && (
              <a className="btn-link" href={result.htmlLink} target="_blank" rel="noreferrer">
                Open in Google Calendar
              </a>
            )}
          </div>
        </div>
      )}

      {tool === "draft_note" && result?.draft && (
        <div className="preview-body">
          <p><strong>{result.draft.title}</strong></p>
          <p className="pre-line">{result.draft.content}</p>
          {result.draft.tags?.length > 0 && (
            <div className="meta-row">
              {result.draft.tags.map((tag) => <span key={tag} className="pill">#{tag}</span>)}
            </div>
          )}
        </div>
      )}

      {tool === "extract_action_items" && (
        <div className="preview-body">
          {result?.items?.length ? (
            <ul className="action-list">
              {result.items.map((line, i) => <li key={i}>{line}</li>)}
            </ul>
          ) : (
            <p className="field-hint">No action items detected.</p>
          )}
        </div>
      )}

      {tool === "classify_priority" && result && (
        <div className="preview-body">
          <div className="meta-row">
            <span className={`badge badge-priority-${result.level}`}>{result.level}</span>
            <span className="pill">score {result.score}/100</span>
            {result.signals?.map((s) => <span key={s} className="pill">{s}</span>)}
          </div>
        </div>
      )}

      {![
        "summarize_text",
        "draft_email",
        "send_email",
        "draft_event",
        "create_event",
        "draft_note",
        "extract_action_items",
        "classify_priority",
      ].includes(tool) && (
        <pre>{JSON.stringify(result, null, 2)}</pre>
      )}
    </div>
  );
}
