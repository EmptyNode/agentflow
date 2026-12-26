# AgentFlow — Approval-First Agent Automation

A full-stack Node.js/React automation platform with **real authentication & per-user isolation**, **multi-provider LLM planning (OpenAI / Gemini / OpenRouter)**, **real email delivery (Resend / SMTP)**, **real Google Calendar events + `.ics` invites**, **MongoDB persistence**, **local MCP preview tools**, and a **mandatory explicit-approval gate**.

## Features

- **Authentication & Isolation**: Built-in signup/login with salted `scrypt` password hashing, HMAC-SHA256 signed `HttpOnly` session cookies, and strict per-user `userId` isolation across all runs and stats.
- **Multi-provider LLM Planner**: LangGraph workflow supporting **OpenAI**, **Google Gemini**, and **OpenRouter** (`LLM_PROVIDER=auto|openai|gemini|openrouter`), plus an offline heuristic fallback when no key is set.
- **Real External Action Tools** (executed only after explicit `confirm: true` approval):
  - `send_email` — sends real email via **Resend API** or **SMTP (`nodemailer`)**
  - `create_event` — creates real events in **Google Calendar API** (Service Account JWT or OAuth token) and provides RFC 5545 `.ics` download
- **Local Preview Tools** (via local MCP stdio server, zero side effects):
  - `summarize_text`, `draft_email`, `draft_event` (with `.ics` download), `draft_note`, `extract_action_items`, `classify_priority`
- **Persistence**: MongoDB (`users` + `runs` collections with compound indexes) or in-memory fallback for local dev.
- **Hardened API & Modern Dashboard**: Security headers, request IDs, `TRUST_PROXY` support, rate limiting, edit/approve/reject/retry/clone/export workflows, audit timeline, live integrations status bar, light/dark themes, and `render.yaml` Blueprint deployment.

## Quick Start

Requires **Node.js 20+**.

```sh
npm install
npm run check
npm start
```

Copy settings from [`.env.example`](.env.example) to connect MongoDB Atlas, OpenAI/Gemini/OpenRouter, Resend/SMTP, and Google Calendar.

## Deployment

See [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) for step-by-step **Render Blueprint** deployment using [`render.yaml`](render.yaml).
See [`docs/API.md`](docs/API.md) for REST endpoint details.
