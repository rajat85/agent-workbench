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
    args: ["run", "--directory", path.join(worktreeRoot, "prefab-ui"), "python", "app.py", "--mcp"],
  });

  mergedTools = await mcpManager.listAllTools();
  console.log(`Loaded ${mergedTools.length} tools:`, mergedTools.map((t) => t.tool.name));
}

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
