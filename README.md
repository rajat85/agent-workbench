# Agent Workbench

A local AI research agent that uses [Ollama](https://ollama.ai) as the reasoning engine and [Model Context Protocol (MCP)](https://modelcontextprotocol.io) to expose tools — Wikipedia search, file I/O, and a live dashboard — all wired together with a Prefab UI frontend.

## How It Works

1. You submit a research query via the dashboard
2. The agent sends the query to a local Ollama model along with the available MCP tools
3. The model iteratively calls tools (Wikipedia search, file writes, dashboard updates) over up to 10 turns
4. Results are persisted to `data/results.json` and streamed live to the UI

```
Prefab UI (port 5175)
      │
      ▼ POST /query
Agent Backend (port 3000)
      │
      ▼ stdio
MCP Server  ──►  search_wikipedia
            ──►  crud_file  ──►  data/
            ──►  update_dashboard
```

## Prerequisites

- [Node.js](https://nodejs.org) 20+
- [Python](https://python.org) 3.11+
- [uv](https://docs.astral.sh/uv/) (Python package manager)
- [Ollama](https://ollama.ai) running locally with a model pulled (e.g. `ollama pull gemma4:latest`)

## Setup

### 1. MCP Server

```bash
cd mcp-server
npm install
npm run build
```

### 2. Agent

```bash
cd agent
npm install
cp .env.example .env
```

Edit `agent/.env`:

```env
OLLAMA_BASE_URL=http://localhost:11434/v1
OLLAMA_MODEL=gemma4:latest          # any model loaded in Ollama
MCP_SERVER_PATH=../mcp-server/dist/index.js
SLACK_WEBHOOK_URL=                  # optional
```

### 3. Prefab UI

```bash
cd prefab-ui
uv sync
```

## Running

Start all three services (in separate terminals):

```bash
# Terminal 1 — Agent backend
cd agent && npm run dev

# Terminal 2 — Dashboard UI
cd prefab-ui && uv run python app.py
```

Open [http://localhost:5175](http://localhost:5175) in your browser.

> The agent also serves a legacy HTML UI at [http://localhost:3000](http://localhost:3000). Set `AGENT_LEGACY_UI=1` in `agent/.env` to use it instead of redirecting to Prefab.

## Project Structure

```
agent/          TypeScript/Express agent loop and REST API
mcp-server/     TypeScript MCP server exposing tools via stdio
prefab-ui/      Python dashboard frontend
data/           Runtime JSON state (gitignored)
```

## Available MCP Tools

| Tool | Description |
|------|-------------|
| `search_wikipedia` | Search Wikipedia and return article summaries |
| `crud_file` | Read and write JSON files in `data/` (path-sandboxed) |
| `update_dashboard` | Persist structured research results to `data/results.json` |
| `slack` | Post a notification to a Slack webhook |

## Environment Variables

| Variable | Service | Default | Description |
|----------|---------|---------|-------------|
| `OLLAMA_BASE_URL` | agent | — | Ollama API base URL |
| `OLLAMA_MODEL` | agent | — | Model name as listed in Ollama |
| `MCP_SERVER_PATH` | agent | — | Path to compiled MCP server binary |
| `SLACK_WEBHOOK_URL` | agent | — | Slack incoming webhook URL (optional) |
| `PORT` | agent | `3000` | Agent HTTP port |
| `PREFAB_URL` | agent | `http://127.0.0.1:5175` | Prefab UI URL for redirect |
| `AGENT_LEGACY_UI` | agent | — | Set to `1` to use embedded HTML UI |
| `AGENT_URL` | prefab-ui | `http://127.0.0.1:3000` | Agent backend URL |
| `PREFAB_PORT` | prefab-ui | `5175` | Dashboard HTTP port |
