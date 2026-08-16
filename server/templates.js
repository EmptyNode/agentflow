export const promptTemplates = Object.freeze([
  {
    id: "standup-recap",
    title: "Standup recap & actions",
    instruction: "Summarize yesterday's sprint progress and extract action items:\n- [ ] Review MCP timeout PR\n- [ ] Confirm staging deploy window\nTODO: Share release notes with the team.",
    allowed: ["summarize_text", "extract_action_items"],
  },
  {
    id: "incident-triage",
    title: "Incident triage",
    instruction: "Urgent outage on webhook worker causing retry storms. Draft an update email to ops@example.com and classify priority.",
    allowed: ["classify_priority", "draft_email"],
  },
  {
    id: "design-review",
    title: "Schedule design review",
    instruction: "Schedule a design review meeting tomorrow to align on the approval workflow UX and capture a short prep note #design #ux.",
    allowed: ["draft_event", "draft_note"],
  },
  {
    id: "weekly-digest",
    title: "Weekly digest draft",
    instruction: "Summarize our Q3 milestones, extract follow-up tasks, and write a concise note #weekly #q3.",
    allowed: ["summarize_text", "extract_action_items", "draft_note"],
  },
]);
