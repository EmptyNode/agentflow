import React, { useState } from "react";
import { apiClient } from "../api/client.js";
import { IntegrationsPanel } from "./IntegrationsPanel.jsx";

export function AuthGate({ integrations, onAuthenticated }) {
  const [mode, setMode] = useState("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const data = mode === "register"
        ? await apiClient.register(name.trim(), email.trim(), password)
        : await apiClient.login(email.trim(), password);
      onAuthenticated(data.user);
    } catch (err) {
      setError(err.message || "Authentication failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="auth-shell">
      <div className="auth-card">
        <p className="eyebrow">APPROVAL-FIRST AUTOMATION</p>
        <h1>AgentFlow</h1>
        <p className="subtitle">
          Sign in to access your isolated workspace, LLM planner, email delivery, and calendar actions.
        </p>

        <div className="tab-group auth-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "login"}
            className={`tab ${mode === "login" ? "tab-active" : ""}`}
            onClick={() => { setMode("login"); setError(""); }}
          >
            Sign in
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "register"}
            className={`tab ${mode === "register" ? "tab-active" : ""}`}
            onClick={() => { setMode("register"); setError(""); }}
          >
            Create account
          </button>
        </div>

        <form className="auth-form" onSubmit={handleSubmit}>
          {mode === "register" && (
            <>
              <label htmlFor="auth-name">Name</label>
              <input
                id="auth-name"
                type="text"
                required
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your name"
              />
            </>
          )}

          <label htmlFor="auth-email">Email</label>
          <input
            id="auth-email"
            type="email"
            required
            maxLength={160}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
          />

          <label htmlFor="auth-password">Password</label>
          <input
            id="auth-password"
            type="password"
            required
            minLength={mode === "register" ? 8 : 1}
            maxLength={128}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={mode === "register" ? "Minimum 8 characters" : "Your password"}
          />

          {error && <p className="error-text" role="alert">{error}</p>}

          <button type="submit" disabled={busy}>
            {busy ? "Please wait..." : mode === "register" ? "Create account" : "Sign in"}
          </button>
        </form>

        {integrations && <IntegrationsPanel integrations={integrations} />}
      </div>
    </main>
  );
}
