import React from "react";

export function IntegrationsPanel({ integrations }) {
  if (!integrations) return null;

  const items = [
    {
      label: "Database",
      active: Boolean(integrations.database?.active),
      detail: integrations.database?.active ? "MongoDB" : "In-memory",
    },
    {
      label: "LLM Planner",
      active: Boolean(integrations.llm?.active),
      detail: integrations.llm?.active
        ? `${integrations.llm.provider} (${integrations.llm.model})`
        : "Offline heuristic",
    },
    {
      label: "Email",
      active: Boolean(integrations.email?.active),
      detail: integrations.email?.active
        ? `${integrations.email.provider} (${integrations.email.from})`
        : "Draft only",
    },
    {
      label: "Calendar",
      active: Boolean(integrations.calendar?.active),
      detail: integrations.calendar?.active
        ? "Google Calendar + .ics"
        : ".ics download only",
    },
  ];

  return (
    <section className="integrations-strip" aria-label="Live integrations status">
      {items.map((item) => (
        <div key={item.label} className="integration-chip">
          <span className={`dot ${item.active ? "dot-on" : "dot-off"}`} aria-hidden="true" />
          <span className="integration-name">{item.label}:</span>
          <span className="integration-val">{item.detail}</span>
        </div>
      ))}
    </section>
  );
}
