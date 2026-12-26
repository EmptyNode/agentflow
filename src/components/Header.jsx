import React from "react";

export function Header({ health, user, theme, onToggleTheme, onLogout }) {
  return (
    <header className="app-header">
      <div>
        <p className="eyebrow">APPROVAL-FIRST AUTOMATION</p>
        <h1>AgentFlow</h1>
        <p className="subtitle">Plan tool calls. Inspect and edit arguments. Explicitly approve real actions.</p>
      </div>
      <div className="header-controls">
        {health && (
          <div className="health-pills" aria-label="System status">
            <span className="pill pill-ok">API ok</span>
            <span className="pill">{health.llmProvider || health.plannerMode}</span>
            <span className="pill">{health.storeMode === "mongodb" ? "MongoDB" : "In-memory"}</span>
          </div>
        )}
        <div className="meta-row">
          {user && <span className="field-hint">{user.name || user.email}</span>}
          <button
            type="button"
            className="btn-ghost"
            onClick={onToggleTheme}
            aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
          >
            {theme === "dark" ? "Light mode" : "Dark mode"}
          </button>
          {user && (
            <button type="button" className="btn-danger-outline" onClick={onLogout}>
              Sign out
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
