# AgentFlow — Approval-First Agent Automation

A local MERN-style prototype combining a LangGraph planner, local MCP preview tools, a hardened Express API, optional MongoDB persistence, and a modular React/Redux Toolkit dashboard.

## Features

- **Approval-first execution**: Every run starts as `pending`, can be inspected or edited in place, and requires explicit confirmation (`confirm: true`) before executing via the local MCP stdio server.
- **Six local preview tools** (no external side effects):
  - `summarize_text` — sentence-aware extractive preview with word/sentence/reading-time metrics
  - `draft_email` — validated local email draft preview (never sends)
  - `draft_event` — validated calendar event preview with duration calculation
  - `draft_note` — structured note preview with normalized tags
  - `extract_action_items` — checklist and action-verb extractor
  - `classify_priority` — deterministic urgency triage (`urgent`, `high`, `medium`, `low`)
- **Offline + LLM planning**: Works completely offline across all six tools via heuristic planning, or switches to OpenAI structured output when `OPENAI_API_KEY` is exported.
- **Full run lifecycle**: Filter, search, edit pending plans, approve, reject with reason, retry failed runs, clone runs, inspect the audit timeline, and export JSON or Markdown.
- **Dashboard UX**: Modular React/Redux Toolkit UI with light/dark themes, quick templates, live health/status pills, stats bar, rich tool preview cards, copy-to-clipboard, bulk JSON export, confirmation modals, toast notifications, and error boundary.
- **API hardening**: Validated environment config, security headers, request IDs, loopback rate limiting, MCP timeout & stderr diagnostics, and graceful shutdown.

## Quick Start

Requires **Node.js 20+**.

```sh
npm install
npm run check
npm start
```

Visit `http://127.0.0.1:3001`.

For active development:

```sh
npm run dev:api   # Express API with --watch
npm run dev       # Vite dev server proxying /api
```

### Optional Configuration

See [`.env.example`](.env.example) for all settings. Common exports:

- `OPENAI_API_KEY` / `LLM_MODEL` — enable LLM structured planning
- `MONGODB_URI` / `MONGODB_DB` — persist runs in MongoDB (start locally with `docker compose up -d`)
- `PORT` / `HOST` — bind address (default `127.0.0.1:3001`)
- `MCP_TIMEOUT_MS` — timeout guard for local MCP tool calls (default `10000`)

## Architecture

```mermaid
flowchart LR
  UI[React + Redux Toolkit UI] --> API[Express API + Middleware]
  API --> PLAN[LangGraph Planner]
  PLAN --> REVIEW[Inspect / Edit / Approve / Reject]
  REVIEW --> MCP[MCP Local Stdio Server]
  API --> STORE[MongoDB or In-Memory Store]
  API --> EXPORT[JSON / Markdown Exporter]
```

See [`docs/API.md`](docs/API.md) for the complete REST API reference and tool catalog.

## Verification

- `npm run check:syntax` — syntax-checks all backend modules
- `npm test` — runs unit and HTTP/MCP integration tests via `node --test`
- `npm run build` — builds the production frontend bundle into `dist/`
- `npm run check` — runs all three sequentially

## Safety Boundaries

AgentFlow is an unauthenticated loopback-only development demo. No emails are sent, no calendar events are created, and no external APIs are mutated. Do not expose the service publicly or store sensitive credentials.
