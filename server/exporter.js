export function formatRunJson(run) {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      schemaVersion: 1,
      run,
    },
    null,
    2
  );
}

export function formatRunMarkdown(run) {
  const lines = [
    `# AgentFlow Run \`${run.id}\``,
    "",
    `- **Status:** ${run.status}`,
    `- **Created:** ${run.createdAt}`,
    `- **Planner Mode:** ${run.plannerMode || "unknown"}`,
    `- **Allowed Tools:** ${(run.allowed || []).join(", ")}`,
  ];

  if (run.rejectionReason) {
    lines.push(`- **Rejection Reason:** ${run.rejectionReason}`);
  }
  if (run.error) {
    lines.push(`- **Error:** ${run.error}`);
  }

  lines.push("", "## Instruction", "", run.instruction, "", "## Plan", "");
  (run.plan || []).forEach((step, idx) => {
    lines.push(`### Step ${idx + 1}: \`${step.tool}\``, "", "```json", JSON.stringify(step.args, null, 2), "```", "");
  });

  if (Array.isArray(run.results) && run.results.length > 0) {
    lines.push("## Preview Results", "");
    run.results.forEach((res, idx) => {
      const status = res.status || "completed";
      const timing = typeof res.durationMs === "number" ? ` (${res.durationMs}ms)` : "";
      lines.push(`### Result ${idx + 1}: \`${res.tool}\` — ${status}${timing}`, "", "```json", JSON.stringify(res.result ?? { error: res.error }, null, 2), "```", "");
    });
  }

  if (Array.isArray(run.audit) && run.audit.length > 0) {
    lines.push("## Audit Trail", "");
    for (const entry of run.audit) {
      const detail = entry.detail ? ` — ${entry.detail}` : "";
      lines.push(`- \`${entry.at}\` **${entry.action}**${detail}`);
    }
    lines.push("");
  }

  return lines.join("\n");
}
