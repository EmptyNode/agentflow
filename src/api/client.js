async function request(path, options = {}) {
  const init = {
    method: options.method || "GET",
    credentials: "same-origin",
    headers: options.body !== undefined ? { "Content-Type": "application/json" } : {},
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  };
  const res = await fetch(`/api/${path}`, init);
  const contentType = res.headers.get("content-type") || "";
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    if (contentType.includes("application/json")) {
      const err = await res.json().catch(() => null);
      if (err?.error) message = err.error;
    }
    const error = new Error(message);
    error.status = res.status;
    throw error;
  }
  return contentType.includes("application/json") ? res.json() : res.text();
}

export const apiClient = {
  getHealth: () => request("health"),
  getIntegrations: () => request("integrations"),
  getTools: () => request("tools"),
  getTemplates: () => request("templates"),
  getStats: () => request("stats"),
  me: () => request("auth/me"),
  register: (name, email, password) =>
    request("auth/register", { method: "POST", body: { name, email, password } }),
  login: (email, password) =>
    request("auth/login", { method: "POST", body: { email, password } }),
  logout: () => request("auth/logout", { method: "POST" }),
  listRuns: ({ status = "all", q = "", limit = 50, offset = 0 } = {}) => {
    const params = new URLSearchParams();
    if (status && status !== "all") params.set("status", status);
    if (q) params.set("q", q);
    params.set("limit", String(limit));
    params.set("offset", String(offset));
    return request(`runs?${params.toString()}`);
  },
  createRun: (instruction, allowed) =>
    request("runs", { method: "POST", body: { instruction, allowed } }),
  updatePlan: (id, plan) =>
    request(`runs/${encodeURIComponent(id)}`, { method: "PATCH", body: { plan } }),
  approveRun: (id, continueOnError = false) =>
    request(`runs/${encodeURIComponent(id)}/approve`, {
      method: "POST",
      body: { confirm: true, continueOnError },
    }),
  rejectRun: (id, reason = "") =>
    request(`runs/${encodeURIComponent(id)}/reject`, {
      method: "POST",
      body: reason ? { reason } : {},
    }),
  retryRun: (id) =>
    request(`runs/${encodeURIComponent(id)}/retry`, { method: "POST" }),
  duplicateRun: (id) =>
    request(`runs/${encodeURIComponent(id)}/duplicate`, { method: "POST" }),
  deleteRun: (id) =>
    request(`runs/${encodeURIComponent(id)}`, { method: "DELETE" }),
  exportRunUrl: (id, format = "json") =>
    `/api/runs/${encodeURIComponent(id)}/export?format=${encodeURIComponent(format)}`,
  calendarIcsUrl: (id) =>
    `/api/runs/${encodeURIComponent(id)}/calendar.ics`,
};
