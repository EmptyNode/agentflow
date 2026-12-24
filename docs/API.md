# AgentFlow Local REST API

Base URL (default): `http://127.0.0.1:3001/api`

All responses include `X-Request-Id`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and loopback rate-limit headers (`X-RateLimit-Limit`, `X-RateLimit-Remaining`).

## Endpoints

| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Service status, version, store mode (`memory` / `mongodb`), planner mode (`offline` / `llm`), and uptime. |
| `GET` | `/api/tools` | Structured catalog of preview tools. Pass `?format=names` for an array of tool names. |
| `GET` | `/api/templates` | Built-in quick-start prompt templates for the dashboard. |
| `GET` | `/api/stats` | Aggregated run counts by status, tool frequency, and average step duration. |
| `GET` | `/api/runs` | List runs with optional `status`, `q`, `limit`, and `offset` query parameters. |
| `GET` | `/api/runs/:id` | Retrieve a single run including its audit trail. |
| `POST` | `/api/runs` | Generate a new pending plan from `{ instruction, allowed }`. |
| `PATCH` | `/api/runs/:id` | Edit the `plan` steps of a `pending` run (validated against the run's allowlist). |
| `POST` | `/api/runs/:id/approve` | Atomically claim and execute a `pending` run. Requires `{ "confirm": true }`. |
| `POST` | `/api/runs/:id/reject` | Mark a `pending` run as `rejected` with an optional `{ reason }`. |
| `POST` | `/api/runs/:id/retry` | Re-execute a `failed` run and increment `retryCount`. |
| `POST` | `/api/runs/:id/duplicate` | Clone an existing run into a new `pending` run. |
| `GET` | `/api/runs/:id/export` | Download a run as JSON (`?format=json`) or Markdown (`?format=markdown`). |
| `DELETE` | `/api/runs/:id` | Delete a non-running run. Returns `409` if the run is currently `running`. |

## Local Preview Tools

- `summarize_text` — Sentence-aware extractive preview with word, sentence, and reading-time metadata.
- `draft_email` — Validates `recipient`, `subject`, and `body`. Creates a local preview only; never sends emails.
- `draft_event` — Validates `title`, ISO `start`, and `end` timestamps and computes duration metadata.
- `draft_note` — Captures a titled local note with normalized lowercase tags.
- `extract_action_items` — Detects checklist lines, TODO markers, and action-oriented sentences.
- `classify_priority` — Scores urgency signals (`urgent`, `high`, `medium`, `low`) deterministically.
