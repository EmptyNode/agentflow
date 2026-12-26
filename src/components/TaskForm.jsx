import React, { useState } from "react";

const MAX_LENGTH = 4000;

export function TaskForm({ tools, templates, busy, onSubmit }) {
  const [instruction, setInstruction] = useState("");
  const [allowed, setAllowed] = useState(["summarize_text"]);

  const toggleTool = (name) => {
    setAllowed((prev) => (prev.includes(name) ? prev.filter((t) => t !== name) : [...prev, name]));
  };

  const applyTemplate = (tpl) => {
    setInstruction(tpl.instruction);
    setAllowed(tpl.allowed);
  };

  const handleSubmit = async (e) => {
    e?.preventDefault();
    const trimmed = instruction.trim();
    if (!trimmed || allowed.length === 0 || busy) return;
    await onSubmit({ instruction: trimmed, allowed });
    setInstruction("");
  };

  const handleKeyDown = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      handleSubmit(e);
    }
  };

  const fallbackTools = tools.length
    ? tools
    : [
        { name: "summarize_text", label: "Summarize Text", description: "Extractive text preview.", configured: true },
        { name: "draft_email", label: "Draft Email", description: "Local email draft.", configured: true },
        { name: "draft_event", label: "Draft Event", description: "Local calendar draft.", configured: true },
      ];

  return (
    <form className="task-form" onSubmit={handleSubmit}>
      {templates.length > 0 && (
        <div className="template-row">
          <span className="field-hint">Quick templates:</span>
          <div className="chip-list">
            {templates.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                className="chip"
                onClick={() => applyTemplate(tpl)}
              >
                {tpl.title}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="label-row">
        <label htmlFor="instruction">Natural-language task</label>
        <span className="field-hint">{instruction.length}/{MAX_LENGTH}</span>
      </div>
      <textarea
        id="instruction"
        required
        maxLength={MAX_LENGTH}
        value={instruction}
        onChange={(e) => setInstruction(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="Describe a task (Ctrl+Enter to plan)..."
      />

      <fieldset>
        <legend>Allowed tools ({allowed.length} selected)</legend>
        <div className="tool-grid">
          {fallbackTools.map((tool) => {
            const active = allowed.includes(tool.name);
            const unconfigured = tool.externalAction && tool.configured === false;
            return (
              <label
                key={tool.name}
                className={`tool-card ${active ? "tool-card-active" : ""} ${unconfigured ? "tool-card-dim" : ""}`}
                title={unconfigured ? "Requires env vars to execute for real" : undefined}
              >
                <input
                  type="checkbox"
                  checked={active}
                  onChange={() => toggleTool(tool.name)}
                />
                <span>
                  <span className="tool-name">
                    {tool.label || tool.name}
                    {tool.externalAction && (
                      <span className={`pill ${unconfigured ? "pill-warn" : "pill-real"}`} style={{ marginLeft: 6 }}>
                        {unconfigured ? "needs config" : "live"}
                      </span>
                    )}
                  </span>
                  <span className="tool-desc">{tool.description}</span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <div className="form-actions">
        <span className="field-hint">External actions (send_email, create_event) run only after explicit approval.</span>
        <button type="submit" disabled={busy || !allowed.length || !instruction.trim()}>
          {busy ? "Working..." : "Generate plan"}
        </button>
      </div>
    </form>
  );
}
