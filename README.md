# AgentFlow — approval-first agent automation

AI-assisted portfolio implementation, December 2026. A local MERN-style prototype with a LangGraph planner, MCP preview tools, an Express API, optional MongoDB persistence and a React/Redux Toolkit dashboard.

## Run
Use Node.js 20+.
```sh
npm install
npm test
npm run build
npm start
```
Visit http://127.0.0.1:3001. For frontend development, run npm run dev in another terminal. Without a model key the planner supports the summarize_text preview only. To enable LLM planning, export OPENAI_API_KEY and optionally LLM_MODEL. MongoDB is optional: docker compose up -d then export MONGODB_URI=mongodb://127.0.0.1:27017.

## Architecture
```mermaid
flowchart LR
  UI[React Redux dashboard] --> API[Express]
  API --> PLAN[LangGraph planner]
  PLAN --> APPROVE[Review and approve]
  APPROVE --> MCP[MCP local stdio server]
  API --> DB[MongoDB or in-memory]
```

Plans are limited to three allowlisted, schema-validated steps. Approval claims a pending run once; the MCP server creates local drafts or extractive text previews only. No emails are sent and no calendar events are created.

## Boundaries and roadmap
This is an unauthenticated loopback-only development demo. Firebase authentication, per-user isolation, real Gmail/Calendar/Instagram OAuth, encrypted token storage, Razorpay payments, durable retries and deployment are not implemented. Do not expose the service publicly or enter sensitive information. Tests are included but should be executed before claiming a working deployment.
