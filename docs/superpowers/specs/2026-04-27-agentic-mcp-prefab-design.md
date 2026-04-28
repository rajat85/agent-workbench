# Agentic MCP Server with Prefab UI — Design Spec

**Date:** 2026-04-27  
**Stack:** TypeScript (Node.js) + Python (uv) + Ollama gemma4:latest (8B Q4_K_M) + Prefab FastMCP  

---

## Overview

A fully local, truly agentic system where a user types a natural language query into a Prefab web UI, an Ollama-powered agent orchestrates two independent MCP servers to fulfill the request, and results appear back in the Prefab dashboard. No cloud services, no API keys, no Slack dependency.

**Demo prompt:** _"Find the ownership details of Tata Sons, save those details in a file and show it to me on the dashboard."_

---

## Architecture

### System Components

```
User (browser @ localhost:8080)
    │  POST /query
    ▼
TS Agent — MCP Host (Node.js, localhost:3000)
    │  spawns via stdio          │  spawns via stdio
    ▼                            ▼
TS MCP Server              Python Prefab FastMCP Server
(search_wikipedia,         (update_dashboard)
 crud_file)                serves UI @ localhost:8080
    │
    ▼  all tool schemas merged, passed to:
Ollama gemma4 @ localhost:11434
```

### Data Flow

1. User types query in Prefab UI → POST to TS Agent
2. TS Agent spawns both MCP servers, calls `listTools()` on each, merges tool registry
3. Merged tool schemas passed to Ollama with user query
4. Agentic loop:
   - Ollama returns `tool_call` → Agent routes to correct MCP server via `callTool()`
   - Tool result fed back to Ollama as `tool` role message
   - Repeats until Ollama returns final text response
5. Final answer returned to Prefab UI → displayed to user
6. Dashboard re-renders with data pushed via `update_dashboard` tool

### What Makes This Truly Agentic

- Tools are **discovered dynamically** via `listTools()` — not hardcoded
- **Ollama decides** tool selection, ordering, and arguments — not the host
- **Multi-turn loop**: Ollama can call N tools across multiple reasoning steps
- **UI is an MCP tool** — the agent actively calls `update_dashboard()` rather than passively reading a file
- Agent orchestrates **two independent MCP servers** simultaneously, routing each call correctly

---

## Packages

### 1. `mcp-server/` — TypeScript MCP Server

**Runtime:** Node.js + TypeScript  
**Transport:** stdio  
**SDK:** `@modelcontextprotocol/sdk`

#### Tools

**`search_wikipedia(query: string)`**
- Calls Wikipedia REST API: `https://en.wikipedia.org/api/rest_v1/page/summary/{query}`
- Returns: `{ title, extract, thumbnail_url, content_urls }`
- No API key required

**`crud_file(op: "create"|"read"|"update"|"delete", path: string, data?: object)`**
- Operates on files under `data/` directory only (path is relative, sandboxed)
- `create`: writes JSON file, fails if exists
- `read`: returns parsed JSON
- `update`: merges new data into existing JSON
- `delete`: removes file
- Returns: operation result or error message

**`notify_slack(message: string)`**  
- Posts to Slack via Incoming Webhook URL (from `.env`)
- Optional — gracefully no-ops if `SLACK_WEBHOOK_URL` not set
- Returns: success/failure status

#### Key Files
```
mcp-server/
├── src/
│   ├── index.ts          — Server entry, registers all tools
│   └── tools/
│       ├── wikipedia.ts  — search_wikipedia implementation
│       ├── file.ts       — crud_file implementation
│       └── slack.ts      — notify_slack implementation
├── package.json
└── tsconfig.json
```

#### Dependencies
```json
{
  "@modelcontextprotocol/sdk": "latest",
  "typescript": "^5",
  "tsx": "latest"
}
```

---

### 2. `agent/` — TS Agent (MCP Host)

**Runtime:** Node.js + TypeScript  
**Role:** MCP Host that spawns both MCP servers, runs the Ollama agentic loop  
**HTTP:** Express on port 3000 — receives queries from Prefab UI

#### Responsibilities

1. On startup: spawn TS MCP Server and Python Prefab FastMCP Server as child processes via stdio
2. Call `listTools()` on both, merge into single tool registry with server routing metadata
3. Expose `POST /query` endpoint
4. On each query: run the agentic tool-calling loop with Ollama
5. Return final response to Prefab UI

#### Agentic Loop (`agent.ts`)

```
while (true) {
  response = ollama.chat({ messages, tools: mergedToolSchemas })
  if (response.finish_reason === "stop") break
  for each tool_call in response.tool_calls:
    server = routingMap[tool_call.name]  // which MCP server owns this tool
    result = await mcpClient[server].callTool(tool_call.name, tool_call.arguments)
    messages.push({ role: "tool", content: result })
}
return response.content
```

#### Key Files
```
agent/
├── src/
│   ├── index.ts         — Express server entry
│   ├── agent.ts         — Ollama agentic loop
│   └── mcp-client.ts    — spawns MCP servers, listTools, callTool, routing
├── package.json
├── tsconfig.json
└── .env                 — SLACK_WEBHOOK_URL (optional), OLLAMA_BASE_URL
```

#### Dependencies
```json
{
  "@modelcontextprotocol/sdk": "latest",
  "openai": "latest",
  "express": "^4",
  "typescript": "^5",
  "tsx": "latest"
}
```

#### Environment Variables
```
OLLAMA_BASE_URL=http://localhost:11434/v1
OLLAMA_MODEL=gemma4:latest
SLACK_WEBHOOK_URL=           # optional
```

---

### 3. `prefab-ui/` — Python Prefab FastMCP Server + UI

**Runtime:** Python ≥ 3.11, managed by `uv`  
**Role:** MCP Server (exposes `update_dashboard` tool) AND web UI host (localhost:8080)

#### MCP Tool

**`update_dashboard(data: object)`**
- Receives structured data from agent (ownership details, source, timestamp)
- Updates Prefab reactive state
- Prefab UI re-renders immediately with new data

#### UI Components (Prefab)

```
PrefabApp (localhost:8080)
├── Input (text field) + Button → POST /query to TS Agent
├── Status badges: "Searching...", "Saving...", "Done"
└── Dashboard (shown after update_dashboard called):
    ├── Column (left sidebar)
    │   ├── Badge: Source (Wikipedia)
    │   ├── Badge: File saved ✓
    │   └── Badge: Agent status
    └── Column (main)
        ├── Card: Company name + description (Markdown)
        ├── BarChart: Ownership percentages
        └── DataTable: Shareholders list
```

#### Key Files
```
prefab-ui/
├── app.py            — FastMCP server + PrefabApp UI definition
├── pyproject.toml    — uv managed, prefab-ui + fastmcp deps
└── .python-version   — 3.11
```

#### Dependencies (`pyproject.toml`)
```toml
[project]
dependencies = [
  "prefab-ui",
  "fastmcp",
]
```

---

## Shared Data

### `data/results.json`

Written by `crud_file` tool, read by Prefab UI as fallback on page load.

```json
{
  "query": "Tata Sons ownership",
  "timestamp": "2026-04-27T10:00:00Z",
  "source": "Wikipedia",
  "company": {
    "name": "Tata Sons",
    "type": "Private limited company",
    "founded": "1917",
    "country": "India",
    "description": "Principal investment holding company..."
  },
  "shareholders": [
    { "name": "Tata Trusts", "percentage": 66 },
    { "name": "Shapoorji Pallonji Group", "percentage": 18 },
    { "name": "Others", "percentage": 16 }
  ]
}
```

---

## Project Structure

```
eag_v3_4_0/
├── mcp-server/          — TypeScript MCP Server (3 tools)
├── agent/               — TS Agent / MCP Host
├── prefab-ui/           — Python Prefab FastMCP Server + UI
├── data/
│   └── results.json     — shared file bridge
└── README.md
```

> Note: Slack (`notify_slack` tool) is optional — agent works fully without it.

---

## Demo Prompt

```
"Find the ownership details of Tata Sons, save those details 
in a file and show it to me on the dashboard."
```

**Expected agent behavior:**
1. Calls `search_wikipedia("Tata Sons")` → gets ownership data
2. Calls `crud_file("create", "results.json", data)` → saves to file
3. Calls `update_dashboard(data)` → Prefab UI renders dashboard
4. Returns final summary text to UI

---

## How to Run

```bash
# Terminal 1 — build MCP server (once)
cd mcp-server && npm install && npm run build

# Terminal 2 — start agent (MCP host, spawns both MCP servers automatically)
cd agent && npm install && npm run dev

# Terminal 3 — start Prefab UI
cd prefab-ui && uv run python app.py

# Open browser
open http://localhost:8080

# Ollama must be running
ollama serve  # if not already running
ollama pull gemma4:latest
```

---

## Constraints & Non-Goals

- **Single-session only** — no persistent memory across queries
- **No authentication** — localhost only, no auth needed
- **No streaming** — Ollama responses returned in full, not streamed
- **Slack is optional** — `notify_slack` tool gracefully no-ops if webhook not configured
- **No test suite** — out of scope for this build
