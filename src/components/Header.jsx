import React from "react";

export function Header({ health, theme, onToggleTheme }) {
  return (
    <header className="app-header">
      <div>
        <p className="eyebrow">LOCAL AUTOMATION LAB</p>
        <h1>AgentFlow</h1>
        <p className="subtitle">Plan tool calls. Inspect and edit arguments. Approve safe local previews.</p>
      </div>
      <div className="header-controls">
        {health && (
          <div className="health-pills" aria-label="System status">
            <span className="pill pill-ok">API ok</span>
            <span className="pill">{health.plannerMode === "llm" ? "LLM planner" : "Offline planner"}</span>
            <span className="pill">{health.storeMode === "mongodb" ? "MongoDB" : "In-memory"}</span>
          </div>
        )}
        <button
          type="button"
          className="btn-ghost"
          onClick={onToggleTheme}
          aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
        >
          {theme === "dark" ? "Light mode" : "Dark mode"}
        </button>
      </div>
    </header>
  );
}
