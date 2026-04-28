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
  res.header("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  next();
});

const mcpManager = new McpClientManager();
let mergedTools: Awaited<ReturnType<typeof mcpManager.listAllTools>> = [];

async function initMcpServers(): Promise<void> {
  const worktreeRoot = path.resolve(__dirname, "../..");

  await mcpManager.connect({
    name: "ts-tools",
    command: "node",
    args: [path.join(worktreeRoot, "mcp-server/dist/index.js")],
  });

  await mcpManager.connect({
    name: "prefab-ui",
    command: "uv",
    args: ["run", "--directory", path.join(worktreeRoot, "prefab-ui"), "python", "mcp_server.py"],
  });

  mergedTools = await mcpManager.listAllTools();
  console.log(`Loaded ${mergedTools.length} tools:`, mergedTools.map((t) => t.tool.name));
}

app.get("/", (_req, res) => {
  res.send(`<!DOCTYPE html>
<html>
<head>
  <title>Research Agent</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 700px; margin: 60px auto; padding: 0 20px; }
    h1 { font-size: 1.5rem; margin-bottom: 24px; }
    input { width: 100%; padding: 10px 14px; font-size: 1rem; border: 1px solid #d1d5db; border-radius: 8px; box-sizing: border-box; }
    button { margin-top: 12px; padding: 10px 24px; background: #111; color: #fff; border: none; border-radius: 8px; font-size: 1rem; cursor: pointer; }
    button:disabled { opacity: 0.5; cursor: not-allowed; }
    #status { margin-top: 16px; font-size: 0.9rem; color: #6b7280; }
    #result { margin-top: 20px; padding: 16px; background: #f9fafb; border-radius: 8px; white-space: pre-wrap; font-size: 0.9rem; display: none; }
    a { color: #2563eb; }
  </style>
</head>
<body>
  <h1>Research Agent</h1>
  <input id="query" type="text" placeholder="e.g. Find ownership details of Tata Sons..." />
  <br/>
  <button id="btn" onclick="runAgent()">Run Agent</button>
  <div id="status"></div>
  <div id="result"></div>
  <script>
    async function runAgent() {
      const query = document.getElementById('query').value.trim();
      if (!query) return;
      const btn = document.getElementById('btn');
      const status = document.getElementById('status');
      const result = document.getElementById('result');
      btn.disabled = true;
      status.textContent = 'Running agent...';
      result.style.display = 'none';
      try {
        const res = await fetch('/query', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query })
        });
        const data = await res.json();
        status.innerHTML = 'Done ✓ — <a href="http://127.0.0.1:5175" target="_blank">refresh dashboard</a>';
        result.textContent = data.result ?? data.error;
        result.style.display = 'block';
      } catch (e) {
        status.textContent = 'Error — check agent terminal';
      }
      btn.disabled = false;
    }
    document.getElementById('query').addEventListener('keydown', e => { if (e.key === 'Enter') runAgent(); });
  </script>
</body>
</html>`);
});

app.options("/query", (_req, res) => res.sendStatus(204));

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
