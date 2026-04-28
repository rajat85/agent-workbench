# Agentic MCP + Prefab UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a fully local agentic system where a user types a query in a Prefab web UI, an Ollama gemma4-powered MCP Host orchestrates two MCP servers (TypeScript tools + Python Prefab FastMCP), and results appear back in the Prefab dashboard.

**Architecture:** A TypeScript Agent acts as MCP Host — it spawns two child processes via stdio (TS MCP Server for internet/file tools, Python Prefab FastMCP Server for UI updates), merges their tool schemas, and runs an Ollama tool-calling loop. The Prefab app serves the UI via FastAPI at localhost:5175 and receives dashboard updates via the `update_dashboard` MCP tool called by the agent.

**Tech Stack:** TypeScript 5 + `@modelcontextprotocol/sdk` + `openai` npm (→ Ollama) + Express 4 | Python 3.11 + `uv` + `prefab-ui` + `fastmcp` + `fastapi` + `uvicorn`

---

## File Map

```
eag_v3_4_0/
├── mcp-server/
│   ├── src/
│   │   ├── index.ts            — MCP Server entry, registers 3 tools
│   │   └── tools/
│   │       ├── wikipedia.ts    — search_wikipedia(query)
│   │       ├── file.ts         — crud_file(op, path, data)
│   │       └── slack.ts        — notify_slack(message)
│   ├── package.json
│   └── tsconfig.json
│
├── agent/
│   ├── src/
│   │   ├── index.ts            — Express entry, POST /query endpoint
│   │   ├── agent.ts            — Ollama agentic tool-calling loop
│   │   └── mcp-client.ts       — spawns MCP servers, listTools, callTool, routing
│   ├── package.json
│   ├── tsconfig.json
│   └── .env
│
├── prefab-ui/
│   ├── app.py                  — FastAPI + PrefabApp UI + FastMCP server
│   ├── pyproject.toml
│   └── .python-version
│
└── data/
    └── results.json            — written by crud_file, fallback for dashboard
```

---

## Task 1: Scaffold mcp-server TypeScript package

**Files:**
- Create: `mcp-server/package.json`
- Create: `mcp-server/tsconfig.json`
- Create: `mcp-server/src/index.ts`

- [ ] **Step 1: Create mcp-server/package.json**

```json
{
  "name": "mcp-server",
  "version": "1.0.0",
  "type": "module",
  "main": "dist/index.js",
  "scripts": {
    "build": "tsc",
    "dev": "tsx src/index.ts"
  },
  "dependencies": {
    "@modelcontextprotocol/sdk": "^1.0.0"
  },
  "devDependencies": {
    "typescript": "^5.4.0",
    "tsx": "^4.7.0",
    "@types/node": "^20.0.0"
  }
}
```

- [ ] **Step 2: Create mcp-server/tsconfig.json**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "outDir": "./dist",
    "rootDir": "./src",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true
  },
  "include": ["src"]
}
```

- [ ] **Step 3: Create mcp-server/src/index.ts (stub)**

```typescript
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";

const server = new Server(
  { name: "mcp-tools-server", version: "1.0.0" },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [],
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => ({
  content: [{ type: "text", text: `Unknown tool: ${request.params.name}` }],
  isError: true,
}));

const transport = new StdioServerTransport();
await server.connect(transport);
```

- [ ] **Step 4: Install dependencies and verify build**

```bash
cd mcp-server && npm install && npm run build
```

Expected: `dist/index.js` created with no TypeScript errors.

- [ ] **Step 5: Commit**

```bash
cd mcp-server
git add package.json tsconfig.json src/index.ts
git commit -m "feat: scaffold mcp-server TypeScript package"
```

---

## Task 2: Implement search_wikipedia tool

**Files:**
- Create: `mcp-server/src/tools/wikipedia.ts`
- Modify: `mcp-server/src/index.ts`

- [ ] **Step 1: Create mcp-server/src/tools/wikipedia.ts**

```typescript
export const wikipediaToolDefinition = {
  name: "search_wikipedia",
  description: "Search Wikipedia for a topic and return a structured summary including title, extract, and URL.",
  inputSchema: {
    type: "object" as const,
    properties: {
      query: {
        type: "string",
        description: "The search term, e.g. 'Tata Sons'",
      },
    },
    required: ["query"],
  },
};

export async function searchWikipedia(query: string): Promise<string> {
  const encoded = encodeURIComponent(query.replace(/ /g, "_"));
  const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encoded}`;

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Wikipedia API error: ${response.status} ${response.statusText}`);
  }

  const data = await response.json() as {
    title: string;
    extract: string;
    content_urls?: { desktop?: { page?: string } };
  };

  return JSON.stringify({
    title: data.title,
    extract: data.extract,
    url: data.content_urls?.desktop?.page ?? "",
  });
}
```

- [ ] **Step 2: Update mcp-server/src/index.ts to register the tool**

Replace the entire file with:

```typescript
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { wikipediaToolDefinition, searchWikipedia } from "./tools/wikipedia.js";
import { fileToolDefinition, crudFile } from "./tools/file.js";
import { slackToolDefinition, notifySlack } from "./tools/slack.js";

const server = new Server(
  { name: "mcp-tools-server", version: "1.0.0" },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [wikipediaToolDefinition, fileToolDefinition, slackToolDefinition],
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    let result: string;

    if (name === "search_wikipedia") {
      result = await searchWikipedia((args as { query: string }).query);
    } else if (name === "crud_file") {
      const { op, path, data } = args as { op: string; path: string; data?: unknown };
      result = await crudFile(op, path, data);
    } else if (name === "notify_slack") {
      result = await notifySlack((args as { message: string }).message);
    } else {
      return { content: [{ type: "text", text: `Unknown tool: ${name}` }], isError: true };
    }

    return { content: [{ type: "text", text: result }] };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { content: [{ type: "text", text: `Error: ${message}` }], isError: true };
  }
});

const transport = new StdioServerTransport();
await server.connect(transport);
```

> Note: file.ts and slack.ts don't exist yet — build will fail until Task 3 and 4. That's fine; fix the imports temporarily by commenting out the two missing imports and their handler branches if you want to verify wikipedia alone.

- [ ] **Step 3: Test wikipedia tool manually**

```bash
cd mcp-server
# Temporarily comment out file.ts and slack.ts imports in index.ts, then:
npm run build && echo '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"search_wikipedia","arguments":{"query":"Tata Sons"}}}' | node dist/index.js
```

Expected: JSON response with `title`, `extract`, `url` fields for Tata Sons.

- [ ] **Step 4: Commit**

```bash
git add src/tools/wikipedia.ts src/index.ts
git commit -m "feat: add search_wikipedia MCP tool"
```

---

## Task 3: Implement crud_file tool

**Files:**
- Create: `mcp-server/src/tools/file.ts`
- Create: `data/` directory

- [ ] **Step 1: Create data directory**

```bash
mkdir -p /Users/rajat.ghosh/projects/rnd/eag_v3_4_0/data
echo '{}' > /Users/rajat.ghosh/projects/rnd/eag_v3_4_0/data/.gitkeep
```

- [ ] **Step 2: Create mcp-server/src/tools/file.ts**

```typescript
import { readFile, writeFile, unlink } from "fs/promises";
import { existsSync, mkdirSync } from "fs";
import path from "path";

const DATA_DIR = path.resolve(process.cwd(), "../data");

function safePath(filePath: string): string {
  const resolved = path.resolve(DATA_DIR, filePath);
  if (!resolved.startsWith(DATA_DIR)) {
    throw new Error("Path traversal not allowed");
  }
  return resolved;
}

export const fileToolDefinition = {
  name: "crud_file",
  description: "Create, read, update, or delete a JSON file in the data directory.",
  inputSchema: {
    type: "object" as const,
    properties: {
      op: {
        type: "string",
        enum: ["create", "read", "update", "delete"],
        description: "Operation to perform",
      },
      path: {
        type: "string",
        description: "Relative file path within data directory, e.g. 'results.json'",
      },
      data: {
        type: "object",
        description: "JSON data to write (required for create/update)",
      },
    },
    required: ["op", "path"],
  },
};

export async function crudFile(op: string, filePath: string, data?: unknown): Promise<string> {
  if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });
  const full = safePath(filePath);

  if (op === "create") {
    if (existsSync(full)) throw new Error(`File already exists: ${filePath}`);
    await writeFile(full, JSON.stringify(data ?? {}, null, 2), "utf8");
    return `Created: ${filePath}`;
  }

  if (op === "read") {
    if (!existsSync(full)) throw new Error(`File not found: ${filePath}`);
    const content = await readFile(full, "utf8");
    return content;
  }

  if (op === "update") {
    const existing = existsSync(full)
      ? JSON.parse(await readFile(full, "utf8"))
      : {};
    const merged = { ...existing, ...(data as object) };
    await writeFile(full, JSON.stringify(merged, null, 2), "utf8");
    return `Updated: ${filePath}`;
  }

  if (op === "delete") {
    if (!existsSync(full)) throw new Error(`File not found: ${filePath}`);
    await unlink(full);
    return `Deleted: ${filePath}`;
  }

  throw new Error(`Unknown op: ${op}`);
}
```

- [ ] **Step 3: Build and test crud_file**

```bash
cd mcp-server && npm run build
echo '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"crud_file","arguments":{"op":"create","path":"test.json","data":{"hello":"world"}}}}' | node dist/index.js
```

Expected: `{"content":[{"type":"text","text":"Created: test.json"}]}`

Verify file was written:
```bash
cat ../data/test.json
```
Expected: `{ "hello": "world" }`

Clean up: `rm ../data/test.json`

- [ ] **Step 4: Commit**

```bash
git add src/tools/file.ts ../data/.gitkeep
git commit -m "feat: add crud_file MCP tool with path sandboxing"
```

---

## Task 4: Implement notify_slack tool

**Files:**
- Create: `mcp-server/src/tools/slack.ts`

- [ ] **Step 1: Create mcp-server/src/tools/slack.ts**

```typescript
export const slackToolDefinition = {
  name: "notify_slack",
  description: "Post a message to a Slack channel via Incoming Webhook. No-ops gracefully if SLACK_WEBHOOK_URL is not configured.",
  inputSchema: {
    type: "object" as const,
    properties: {
      message: {
        type: "string",
        description: "The message text to post to Slack",
      },
    },
    required: ["message"],
  },
};

export async function notifySlack(message: string): Promise<string> {
  const webhookUrl = process.env.SLACK_WEBHOOK_URL;
  if (!webhookUrl) {
    return "Slack notification skipped: SLACK_WEBHOOK_URL not configured";
  }

  const response = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: message }),
  });

  if (!response.ok) {
    throw new Error(`Slack webhook error: ${response.status}`);
  }

  return "Slack notification sent";
}
```

- [ ] **Step 2: Build full server with all 3 tools**

Uncomment any temporarily commented imports in `index.ts`, then:

```bash
cd mcp-server && npm run build
```

Expected: Zero TypeScript errors.

- [ ] **Step 3: Verify all 3 tools are listed**

```bash
echo '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}' | node dist/index.js
```

Expected: JSON listing `search_wikipedia`, `crud_file`, `notify_slack`.

- [ ] **Step 4: Commit**

```bash
git add src/tools/slack.ts src/index.ts
git commit -m "feat: add notify_slack tool, complete mcp-server with 3 tools"
```

---

## Task 5: Scaffold agent TypeScript package

**Files:**
- Create: `agent/package.json`
- Create: `agent/tsconfig.json`
- Create: `agent/.env`

- [ ] **Step 1: Create agent/package.json**

```json
{
  "name": "agent",
  "version": "1.0.0",
  "type": "module",
  "scripts": {
    "dev": "tsx src/index.ts",
    "build": "tsc"
  },
  "dependencies": {
    "@modelcontextprotocol/sdk": "^1.0.0",
    "openai": "^4.47.0",
    "express": "^4.19.0"
  },
  "devDependencies": {
    "typescript": "^5.4.0",
    "tsx": "^4.7.0",
    "@types/node": "^20.0.0",
    "@types/express": "^4.17.0"
  }
}
```

- [ ] **Step 2: Create agent/tsconfig.json**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "outDir": "./dist",
    "rootDir": "./src",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true
  },
  "include": ["src"]
}
```

- [ ] **Step 3: Create agent/.env**

```
OLLAMA_BASE_URL=http://localhost:11434/v1
OLLAMA_MODEL=gemma4:latest
SLACK_WEBHOOK_URL=
MCP_SERVER_PATH=../mcp-server/dist/index.js
PREFAB_MCP_PATH=../prefab-ui/app.py
```

- [ ] **Step 4: Install dependencies**

```bash
cd agent && npm install
```

Expected: `node_modules` created, no errors.

- [ ] **Step 5: Commit**

```bash
git add package.json tsconfig.json .env
git commit -m "feat: scaffold agent package"
```

---

## Task 6: Implement mcp-client.ts (MCP Host connection layer)

**Files:**
- Create: `agent/src/mcp-client.ts`

- [ ] **Step 1: Create agent/src/mcp-client.ts**

```typescript
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import type { Tool } from "@modelcontextprotocol/sdk/types.js";

export interface McpServerConfig {
  name: string;
  command: string;
  args: string[];
  env?: Record<string, string>;
}

export interface MergedTool {
  tool: Tool;
  serverName: string;
}

export class McpClientManager {
  private clients: Map<string, Client> = new Map();

  async connect(config: McpServerConfig): Promise<void> {
    const transport = new StdioClientTransport({
      command: config.command,
      args: config.args,
      env: config.env,
    });

    const client = new Client(
      { name: `host-for-${config.name}`, version: "1.0.0" },
      { capabilities: {} }
    );

    await client.connect(transport);
    this.clients.set(config.name, client);
  }

  async listAllTools(): Promise<MergedTool[]> {
    const merged: MergedTool[] = [];
    for (const [serverName, client] of this.clients) {
      const { tools } = await client.listTools();
      for (const tool of tools) {
        merged.push({ tool, serverName });
      }
    }
    return merged;
  }

  async callTool(serverName: string, toolName: string, args: Record<string, unknown>): Promise<string> {
    const client = this.clients.get(serverName);
    if (!client) throw new Error(`No client for server: ${serverName}`);

    const result = await client.callTool({ name: toolName, arguments: args });
    const content = result.content as Array<{ type: string; text?: string }>;
    return content.map((c) => c.text ?? "").join("\n");
  }

  async disconnectAll(): Promise<void> {
    for (const client of this.clients.values()) {
      await client.close();
    }
    this.clients.clear();
  }
}
```

- [ ] **Step 2: Commit**

```bash
cd agent
git add src/mcp-client.ts
git commit -m "feat: implement McpClientManager for multi-server MCP hosting"
```

---

## Task 7: Implement agent.ts (Ollama agentic loop)

**Files:**
- Create: `agent/src/agent.ts`

- [ ] **Step 1: Create agent/src/agent.ts**

```typescript
import OpenAI from "openai";
import type { MergedTool, McpClientManager } from "./mcp-client.js";

function buildOllamaTools(mergedTools: MergedTool[]): OpenAI.Chat.ChatCompletionTool[] {
  return mergedTools.map(({ tool }) => ({
    type: "function" as const,
    function: {
      name: tool.name,
      description: tool.description ?? "",
      parameters: tool.inputSchema as Record<string, unknown>,
    },
  }));
}

export async function runAgent(
  query: string,
  mcpManager: McpClientManager,
  mergedTools: MergedTool[]
): Promise<string> {
  const client = new OpenAI({
    baseURL: process.env.OLLAMA_BASE_URL ?? "http://localhost:11434/v1",
    apiKey: "ollama",
  });

  const model = process.env.OLLAMA_MODEL ?? "gemma4:latest";
  const toolRoutingMap = new Map(mergedTools.map(({ tool, serverName }) => [tool.name, serverName]));
  const ollamaTools = buildOllamaTools(mergedTools);

  const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [
    {
      role: "system",
      content:
        "You are a helpful research agent. Use the available tools to answer the user's request completely. " +
        "Always: 1) search for information, 2) save it to a file called results.json, 3) update the dashboard with the data.",
    },
    { role: "user", content: query },
  ];

  for (let turn = 0; turn < 10; turn++) {
    const response = await client.chat.completions.create({
      model,
      messages,
      tools: ollamaTools,
      tool_choice: "auto",
    });

    const choice = response.choices[0];
    messages.push(choice.message);

    if (choice.finish_reason === "stop" || !choice.message.tool_calls?.length) {
      return choice.message.content ?? "Done.";
    }

    for (const toolCall of choice.message.tool_calls) {
      const { name, arguments: argsStr } = toolCall.function;
      const args = JSON.parse(argsStr) as Record<string, unknown>;
      const serverName = toolRoutingMap.get(name);

      if (!serverName) {
        messages.push({
          role: "tool",
          tool_call_id: toolCall.id,
          content: `Error: unknown tool ${name}`,
        });
        continue;
      }

      let result: string;
      try {
        result = await mcpManager.callTool(serverName, name, args);
      } catch (err) {
        result = `Error: ${err instanceof Error ? err.message : String(err)}`;
      }

      messages.push({
        role: "tool",
        tool_call_id: toolCall.id,
        content: result,
      });
    }
  }

  return "Agent reached max turns without completing.";
}
```

- [ ] **Step 2: Commit**

```bash
git add src/agent.ts
git commit -m "feat: implement Ollama agentic tool-calling loop"
```

---

## Task 8: Implement agent/src/index.ts (Express HTTP entry)

**Files:**
- Create: `agent/src/index.ts`

- [ ] **Step 1: Create agent/src/index.ts**

```typescript
import "dotenv/config";
import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import { McpClientManager } from "./mcp-client.js";
import { runAgent } from "./agent.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json());

app.use((_req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Headers", "Content-Type");
  next();
});

const mcpManager = new McpClientManager();
let mergedTools: Awaited<ReturnType<typeof mcpManager.listAllTools>> = [];

async function initMcpServers(): Promise<void> {
  const mcpServerPath = process.env.MCP_SERVER_PATH ?? "../mcp-server/dist/index.js";
  const prefabMcpPath = process.env.PREFAB_MCP_PATH ?? "../prefab-ui/app.py";

  await mcpManager.connect({
    name: "ts-tools",
    command: "node",
    args: [path.resolve(__dirname, "../../..", mcpServerPath)],
  });

  await mcpManager.connect({
    name: "prefab-ui",
    command: "uv",
    args: ["run", "python", path.resolve(__dirname, "../../..", prefabMcpPath)],
  });

  mergedTools = await mcpManager.listAllTools();
  console.log(`Loaded ${mergedTools.length} tools:`, mergedTools.map((t) => t.tool.name));
}

app.post("/query", async (req, res) => {
  const { query } = req.body as { query?: string };
  if (!query) {
    res.status(400).json({ error: "query is required" });
    return;
  }

  try {
    const result = await runAgent(query, mcpManager, mergedTools);
    res.json({ result });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: message });
  }
});

app.get("/health", (_req, res) => res.json({ status: "ok", tools: mergedTools.length }));

const PORT = 3000;
initMcpServers()
  .then(() => {
    app.listen(PORT, () => console.log(`Agent listening on http://localhost:${PORT}`));
  })
  .catch((err) => {
    console.error("Failed to init MCP servers:", err);
    process.exit(1);
  });
```

> Note: This needs `dotenv` — add it: `npm install dotenv`

- [ ] **Step 2: Add dotenv dependency**

```bash
cd agent && npm install dotenv
```

- [ ] **Step 3: Verify TypeScript compiles**

```bash
cd agent && npm run build
```

Expected: `dist/index.js` created with no errors.

- [ ] **Step 4: Commit**

```bash
git add src/index.ts package.json package-lock.json
git commit -m "feat: add Express entry point, wire MCP servers and agent loop"
```

---

## Task 9: Scaffold prefab-ui Python package

**Files:**
- Create: `prefab-ui/pyproject.toml`
- Create: `prefab-ui/.python-version`

- [ ] **Step 1: Create prefab-ui/.python-version**

```
3.11
```

- [ ] **Step 2: Create prefab-ui/pyproject.toml**

```toml
[project]
name = "prefab-ui-app"
version = "0.1.0"
requires-python = ">=3.11"
dependencies = [
    "prefab-ui",
    "fastmcp",
    "fastapi",
    "uvicorn[standard]",
]

[build-system]
requires = ["hatchling"]
build-backend = "hatchling.build"
```

- [ ] **Step 3: Initialize uv and install deps**

```bash
cd prefab-ui && uv sync
```

Expected: `.venv` created, all dependencies installed.

- [ ] **Step 4: Commit**

```bash
git add pyproject.toml .python-version
git commit -m "feat: scaffold prefab-ui Python package with uv"
```

---

## Task 10: Implement prefab-ui/app.py (FastAPI + Prefab dashboard + FastMCP server)

**Files:**
- Create: `prefab-ui/app.py`

- [ ] **Step 1: Create prefab-ui/app.py**

```python
import json
import os
import threading
from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import HTMLResponse
from fastmcp import FastMCP
from prefab_ui.app import PrefabApp
from prefab_ui.components import (
    Badge,
    Card,
    Column,
    DataTable,
    DataTableColumn,
    Heading,
    Input,
    Row,
    Text,
)
from prefab_ui.components.charts import BarChart, ChartSeries
from prefab_ui.actions import Fetch, SetState
from prefab_ui.rx import RESULT

DATA_FILE = Path(__file__).parent.parent / "data" / "results.json"

# Shared state updated by the MCP tool
_dashboard_data: dict = {}
_dashboard_lock = threading.Lock()


def build_app(data: dict) -> PrefabApp:
    """Build the Prefab UI. Called on each page load and after update_dashboard."""
    company = data.get("company", {})
    shareholders = data.get("shareholders", [])
    status = data.get("_status", "")

    chart_data = [
        {"shareholder": s["name"], "percentage": s["percentage"]}
        for s in shareholders
    ]

    with Column(gap=6, css_class="p-6 max-w-4xl mx-auto") as view:
        Heading("Research Dashboard")

        with Row(gap=4, css_class="items-start"):
            Input(
                name="query",
                placeholder="e.g. Find ownership details of Tata Sons...",
                css_class="flex-1",
            )
            # Button posts query to the TS Agent
            from prefab_ui.components import Button
            Button(
                "Run Agent",
                on_click=[
                    SetState("status", "Running agent..."),
                    Fetch.post(
                        "http://localhost:3000/query",
                        body={"query": "{{ query }}"},
                        on_success=[
                            SetState("status", "Done"),
                            SetState("agent_result", RESULT),
                        ],
                        on_error=SetState("status", "Error — check agent logs"),
                    ),
                ],
            )

        Badge("{{ status }}", variant="secondary")

        if company:
            with Card(css_class="p-4"):
                Heading(company.get("name", ""), level=2)
                Text(company.get("description", ""))
                with Row(gap=2, css_class="mt-2"):
                    Badge(f"Type: {company.get('type', '')}", variant="outline")
                    Badge(f"Founded: {company.get('founded', '')}", variant="outline")
                    Badge(f"Country: {company.get('country', '')}", variant="outline")

            if shareholders:
                with Card(css_class="p-4"):
                    Heading("Ownership Breakdown", level=3)
                    BarChart(
                        data=chart_data,
                        series=[ChartSeries(data_key="percentage", label="Ownership %")],
                        x_axis="shareholder",
                        show_legend=True,
                        show_grid=True,
                        height=280,
                    )

                DataTable(
                    columns=[
                        DataTableColumn(key="name", header="Shareholder", sortable=True),
                        DataTableColumn(
                            key="percentage",
                            header="Ownership %",
                            sortable=True,
                            align="right",
                            format="number",
                        ),
                    ],
                    rows=shareholders,
                    search=True,
                )

        if data.get("source"):
            Text(f"Source: {data['source']} | Saved to: {data.get('_file', 'results.json')}")

    initial_state = {
        "query": "",
        "status": status or ("Data loaded" if company else "Enter a query above to start"),
        "agent_result": None,
    }

    return PrefabApp(title="Research Dashboard", view=view, state=initial_state)


# FastAPI app
api = FastAPI()

@api.get("/", response_class=HTMLResponse)
def index():
    with _dashboard_lock:
        data = dict(_dashboard_data)
    # Fall back to results.json on page load
    if not data and DATA_FILE.exists():
        with open(DATA_FILE) as f:
            data = json.load(f)
    return HTMLResponse(build_app(data).html())


# FastMCP server — exposes update_dashboard as an MCP tool
mcp = FastMCP("prefab-ui-server")

@mcp.tool
def update_dashboard(data: dict) -> str:
    """Update the Prefab dashboard with new research data. Call this after saving results."""
    with _dashboard_lock:
        _dashboard_data.clear()
        _dashboard_data.update(data)
    return "Dashboard updated"


if __name__ == "__main__":
    import uvicorn

    # Run FastAPI web server (serves the Prefab UI)
    uvicorn.run(api, host="127.0.0.1", port=5175)
```

> **Important note on FastMCP + FastAPI dual mode:** The FastAPI server serves the Prefab HTML UI. The FastMCP server exposes the `update_dashboard` MCP tool over stdio (for the agent). Both run in the same Python process. The agent starts this as a child process — stdio is used by FastMCP, HTTP is used for the browser UI. Run `uv run python app.py` for the browser UI. The agent spawns it differently — see Task 11.

- [ ] **Step 2: Test the Prefab UI loads**

```bash
cd prefab-ui && uv run python app.py
```

Expected: Server starts on `http://127.0.0.1:5175`. Open in browser — should show the Research Dashboard with an empty state (no data yet).

- [ ] **Step 3: Commit**

```bash
git add app.py
git commit -m "feat: implement Prefab dashboard with FastAPI + FastMCP update_dashboard tool"
```

---

## Task 11: Fix agent to correctly spawn prefab-ui as MCP server

**Files:**
- Modify: `agent/src/index.ts`

The Prefab FastMCP server needs to be launched in MCP mode (stdio), not web server mode. Add an environment variable to control this.

- [ ] **Step 1: Update prefab-ui/app.py to support MCP-only mode**

Add at the top of the `if __name__ == "__main__":` block:

```python
if __name__ == "__main__":
    import sys
    import uvicorn

    if "--mcp" in sys.argv:
        # Run as MCP stdio server only (for agent to spawn)
        mcp.run(transport="stdio")
    else:
        # Run as web UI
        uvicorn.run(api, host="127.0.0.1", port=5175)
```

- [ ] **Step 2: Update agent/src/index.ts prefab-ui connection to pass --mcp flag**

Find the `mcpManager.connect` call for `prefab-ui` and update:

```typescript
await mcpManager.connect({
  name: "prefab-ui",
  command: "uv",
  args: ["run", "python", path.resolve(__dirname, "../../../prefab-ui/app.py"), "--mcp"],
});
```

- [ ] **Step 3: Rebuild agent**

```bash
cd agent && npm run build
```

Expected: No TypeScript errors.

- [ ] **Step 4: Commit**

```bash
git add ../prefab-ui/app.py src/index.ts
git commit -m "fix: prefab-ui supports --mcp flag for stdio transport vs web UI mode"
```

---

## Task 12: End-to-end integration test

**Files:** No new files — this is a manual verification step.

- [ ] **Step 1: Ensure Ollama is running with gemma4**

```bash
ollama serve &   # skip if already running
ollama list      # verify gemma4:latest is present
```

Expected: `gemma4:latest` appears in the list.

- [ ] **Step 2: Build mcp-server**

```bash
cd mcp-server && npm run build
```

- [ ] **Step 3: Start Prefab UI (web mode)**

```bash
cd prefab-ui && uv run python app.py
```

Open `http://127.0.0.1:5175` — dashboard should load with empty state (note: spec says 8080 but 5175 is the actual Prefab default — use 5175).

- [ ] **Step 4: Start agent (new terminal)**

```bash
cd agent && npm run dev
```

Expected output:
```
Loaded 4 tools: [ 'search_wikipedia', 'crud_file', 'notify_slack', 'update_dashboard' ]
Agent listening on http://localhost:3000
```

- [ ] **Step 5: Send the demo query via curl**

```bash
curl -X POST http://localhost:3000/query \
  -H "Content-Type: application/json" \
  -d '{"query": "Find the ownership details of Tata Sons, save those details in a file and show it to me on the dashboard."}'
```

Expected: JSON response with agent's final answer. Also verify:
- `data/results.json` was created with ownership data
- `http://127.0.0.1:5175` (refresh) shows the Tata Sons dashboard with bar chart and table

- [ ] **Step 6: Test from Prefab UI**

Open `http://127.0.0.1:5175`, type the demo query in the input field, click "Run Agent". The status badge should update to "Running agent..." then "Done", and the dashboard should re-render with ownership data.

- [ ] **Step 7: Final commit**

```bash
git add -A
git commit -m "feat: complete agentic MCP + Prefab dashboard system"
```

---

## Demo Prompt

```
Find the ownership details of Tata Sons, save those details in a file
and show it to me on the dashboard.
```

**Expected agent tool sequence:**
1. `search_wikipedia("Tata Sons")` → gets title, extract, URL
2. `crud_file("create", "results.json", { company, shareholders, source, timestamp })` → saves file
3. `update_dashboard({ company, shareholders, source, _file: "results.json" })` → dashboard renders
4. Final answer returned to UI

---

## Troubleshooting

**Ollama tool calling fails (gemma4 doesn't support tools):**
Switch model in `agent/.env`:
```
OLLAMA_MODEL=qwen2.5:7b
```
Run: `ollama pull qwen2.5:7b`

**Port 5175 already in use:**
`prefab serve` auto-increments ports. Update `PREFAB_MCP_PATH` env or check console output for actual port.

**MCP server path resolution errors:**
The `path.resolve` in `agent/src/index.ts` uses `__dirname` — verify the relative paths match your actual directory layout from the `agent/src/` directory.

**`data/` directory not found:**
The `crud_file` tool creates it automatically. If running mcp-server from a different cwd, set `DATA_DIR` as an absolute path in `file.ts`.
