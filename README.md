# AskNovaX

AskNovaX is a web chat widget backed by an API and PostgreSQL with pgvector. The API serves the widget assets and a demo website; a separate frontend development server is not needed.

## Prerequisites

- Node.js 22 or later (tested with Node.js 22.23.0)
- Docker Desktop, running, for PostgreSQL
- An LLM API key (optional; required only for chat replies)

## Getting started

### 1. Configure the environment

Copy `.env.example` to `.env` in the project root. The example includes the local database URL and default server settings. You can leave `LLM_API_KEY` blank to run the app without chat replies.

In PowerShell:

```powershell
Copy-Item .env.example .env
```

In Bash:

```bash
cp .env.example .env
```

### 2. Start and prepare the database

From the project root:

```bash
npm run db:up
npm run migrate
npm run seed
```

This starts PostgreSQL with pgvector in Docker, mapped to host port `55432`. The migration creates the tables and the seed adds a demo business and widget key; both are safe to rerun.

Check that the database container is running:

```bash
docker compose ps
```

PostgreSQL runs in Docker; no separate local PostgreSQL installation is needed.

### 3. Install dependencies and start the app

```bash
npm install
npm start
```

For development with automatic restarts when files change, use `npm run dev` instead of `npm start`.

Open these URLs after the server starts:

- Demo website: <http://localhost:3000/demo/>
- Widget loader: <http://localhost:3000/widget/loader.js>
- Health check: <http://localhost:3000/api/health>
- Demo widget configuration: <http://localhost:3000/api/widget/config?key=demo-widget-key>

The business dashboard and super admin UI described in the architecture documents have not been built yet. Currently, the project includes the chat widget, demo site, and API.

## Configure chat replies

Set your provider's API key in `.env`. The app uses an OpenAI-compatible chat completions API; update the base URL and model if your provider requires different values:

```dotenv
LLM_API_KEY=your_provider_key
LLM_BASE_URL=https://api.openai.com/v1
LLM_MODEL=gpt-4o-mini
```

Restart the server after changing `.env`. Without an API key, the site loads, but chat replies are unavailable and the widget reports that the assistant is not configured.

## Cold start

After configuring `.env`, the complete setup sequence is:

```bash
npm install
npm run db:up
npm run migrate
npm run seed
npm start
```

Then open <http://localhost:3000/demo/>.

## Stopping the app

Stop the API with `Ctrl+C` in its terminal. Stop the database while keeping its data with:

```bash
npm run db:down
```

To stop the database and delete its persisted data:

```bash
docker compose down -v
```
