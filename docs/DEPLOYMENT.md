# Deploying AgentFlow Live on Render

AgentFlow runs as a single Node.js 20 web service serving both the React dashboard (`dist/`) and the Express API + local MCP stdio server.

## 1. Deploy via Render Blueprint
1. Open [Render Dashboard](https://dashboard.render.com/) → **New + → Blueprint**.
2. Select **`EmptyNode/agentflow`**.
3. Render reads [`render.yaml`](../render.yaml) automatically and auto-generates `SESSION_SECRET`.

## 2. Connect Real Services (Environment Variables)
Set the following in **Render → Environment** (leave any unused ones blank):

| Integration | Required Env Vars | Notes |
| :--- | :--- | :--- |
| **MongoDB Atlas** (persistent DB) | `MONGODB_URI`, `MONGODB_DB=agentflow` | Create a free M0 cluster on [MongoDB Atlas](https://www.mongodb.com/atlas) and allow Render IP access (`0.0.0.0/0` in Network Access). |
| **LLM Planner** (real AI planning) | **One of:** `OPENAI_API_KEY`, `GEMINI_API_KEY`, or `OPENROUTER_API_KEY` (optional `LLM_MODEL`) | `LLM_PROVIDER=auto` picks the first configured key. Gemini offers a free API tier via Google AI Studio. |
| **Email Sending** (real `send_email`) | **Resend:** `RESEND_API_KEY`, `RESEND_FROM` **OR SMTP:** `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | For Gmail SMTP, use a 16-character Gmail **App Password** (requires 2FA). |
| **Google Calendar** (real `create_event`) | `GOOGLE_SERVICE_ACCOUNT_JSON` **or** `GOOGLE_CALENDAR_ACCESS_TOKEN`, plus `GOOGLE_CALENDAR_ID` & `GOOGLE_CALENDAR_TIMEZONE` | Share your target Google Calendar with the service account `client_email` (Editor permission). Even without Google credentials, `.ics` invite downloads work immediately. |

## 3. Verify Live Status
1. Open `https://<your-app>.onrender.com/api/health` and confirm `"status": "ok"` and each integration shows `"active": true`.
2. Open `https://<your-app>.onrender.com/`, **Create account**, and inspect the live integration status strip.
3. For zero cold-start sleep, upgrade the Render service plan from **Free** to **Starter**.
