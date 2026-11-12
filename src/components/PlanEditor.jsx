import React, { useState } from "react";

export function PlanEditor({ plan, busy, onSave, onCancel }) {
  const [draft, setDraft] = useState(() => JSON.stringify(plan, null, 2));
  const [error, setError] = useState("");

  const handleSave = async () => {
    setError("");
    let parsed;
    try {
      parsed = JSON.parse(draft);
    } catch {
      setError("Plan must be valid JSON.");
      return;
    }
    if (!Array.isArray(parsed) || parsed.length < 1 || parsed.length > 3) {
      setError("Plan must be an array of 1 to 3 steps.");
      return;
    }
    await onSave(parsed);
  };

  return (
    <div className="plan-editor">
      <label className="field-hint">Edit plan JSON before approving (1–3 allowlisted steps):</label>
      <textarea
        className="code-textarea"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        aria-label="Editable plan JSON"
      />
      {error && <p className="error-text" role="alert">{error}</p>}
      <div className="action-row">
        <button type="button" disabled={busy} onClick={handleSave}>Save plan</button>
        <button type="button" className="btn-ghost" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}
