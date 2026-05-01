import "dotenv/config";
import { randomUUID } from "crypto";
import express from "express";
import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { McpClientManager } from "./mcp-client.js";
import { type AgentProgressEvent, runAgent } from "./agent.js";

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
let projectRoot = path.resolve(__dirname, "../..");
const prefabUrl = process.env.PREFAB_URL ?? "http://127.0.0.1:5175";

interface StoredProgressEvent extends AgentProgressEvent {
  order: number;
  timestamp: string;
}

interface AgentStatus {
  run_id: string;
  query: string;
  status: "idle" | "running" | "done" | "error";
  current: string;
  started_at: string;
  updated_at: string;
  events: StoredProgressEvent[];
}

function preview(text: string): string {
  return text.length > 300 ? `${text.slice(0, 300)}...` : text;
}

async function readJsonFile<T>(filePath: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await readFile(filePath, "utf8")) as T;
  } catch {
    return fallback;
  }
}

function createProgressReporter(query: string, statusPath: string) {
  const now = new Date().toISOString();
  const state: AgentStatus = {
    run_id: randomUUID(),
    query,
    status: "running",
    current: "Query received",
    started_at: now,
    updated_at: now,
    events: [],
  };

  async function persist(): Promise<void> {
    await mkdir(path.dirname(statusPath), { recursive: true });
    await writeFile(statusPath, JSON.stringify(state, null, 2), "utf8");
  }

  async function report(event: AgentProgressEvent): Promise<void> {
    state.updated_at = new Date().toISOString();
    state.current = event.label;
    if (event.status === "error") state.status = "error";
    state.events.push({
      ...event,
      order: state.events.length + 1,
      timestamp: state.updated_at,
    });
    await persist();
  }

  async function start(): Promise<void> {
    await report({
      phase: "thinking",
      label: "Query received",
      status: "running",
      detail: "Starting agent run",
    });
  }

  async function complete(result: string): Promise<void> {
    state.status = "done";
    state.current = "Done";
    await report({
      phase: "tool_finished",
      label: "Done",
      status: "ok",
      detail: preview(result),
    });
  }

  async function fail(message: string): Promise<void> {
    state.status = "error";
    state.current = "Error";
    await report({
      phase: "tool_finished",
      label: "Error",
      status: "error",
      detail: message,
    });
  }

  return { report, start, complete, fail };
}

async function initMcpServers(): Promise<void> {
  projectRoot = path.resolve(__dirname, "../..");

  await mcpManager.connect({
    name: "ts-tools",
    command: "node",
    args: [path.join(projectRoot, "mcp-server/dist/index.js")],
  });

  mergedTools = await mcpManager.listAllTools();
  console.log(`Loaded ${mergedTools.length} tools:`, mergedTools.map((t) => t.tool.name));
}

app.get("/", (_req, res, next) => {
  if (process.env.AGENT_LEGACY_UI === "1") {
    next();
    return;
  }

  res.redirect(prefabUrl);
});

app.get("/", (_req, res) => {
  res.send(`<!DOCTYPE html>
<html>
<head>
  <title>Agent Workbench</title>
  <style>
    :root {
      color-scheme: light;
      --bg: #f4f6f8;
      --panel: #ffffff;
      --panel-soft: #f8fafc;
      --border: #d8dee8;
      --border-strong: #c3ccda;
      --ink: #101828;
      --muted: #667085;
      --soft: #eef3f8;
      --blue: #175cd3;
      --blue-soft: #eff8ff;
      --teal: #0f766e;
      --teal-soft: #ecfdf3;
      --amber: #b54708;
      --amber-soft: #fffaeb;
      --bad: #b42318;
      --bad-soft: #fef3f2;
      --shadow: 0 1px 2px rgba(16, 24, 40, .06);
    }
    * { box-sizing: border-box; }
    html, body { min-height: 100%; }
    body {
      margin: 0;
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      color: var(--ink);
      background: var(--bg);
    }
    body, input, button { letter-spacing: 0; }
    header {
      height: 52px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding: 0 18px;
      border-bottom: 1px solid var(--border);
      background: rgba(255, 255, 255, .94);
      backdrop-filter: blur(10px);
      position: sticky;
      top: 0;
      z-index: 4;
    }
    h1 { font-size: 1rem; margin: 0; font-weight: 700; }
    h2 { font-size: .95rem; margin: 0; font-weight: 700; }
    h3 { font-size: .82rem; margin: 0; font-weight: 700; color: #344054; }
    p { margin: 0; }
    a { color: #075985; text-decoration: none; }
    a:hover { text-decoration: underline; }
    main {
      display: grid;
      grid-template-columns: minmax(320px, 380px) minmax(0, 1fr);
      gap: 12px;
      padding: 12px;
      min-height: calc(100vh - 52px);
    }
    section { min-height: 0; }
    .left-rail, .workspace { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
    .panel {
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 8px;
      box-shadow: var(--shadow);
      min-width: 0;
    }
    .panel-header {
      min-height: 42px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 10px 12px;
      border-bottom: 1px solid var(--border);
    }
    .panel-body { padding: 12px; }
    .composer { padding: 12px; }
    .query { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px; align-items: center; }
    input {
      width: 100%;
      height: 42px;
      padding: 0 12px;
      font-size: .94rem;
      border: 1px solid var(--border-strong);
      border-radius: 8px;
      background: #fff;
      outline: none;
    }
    input:focus { border-color: #7aa7d9; box-shadow: 0 0 0 3px rgba(23, 92, 211, .10); }
    button {
      border: 0;
      border-radius: 8px;
      padding: 0 16px;
      height: 42px;
      background: #111827;
      color: #fff;
      font-weight: 700;
      cursor: pointer;
      min-width: 76px;
    }
    button:disabled { opacity: .55; cursor: not-allowed; }
    .meta { color: var(--muted); font-size: .82rem; line-height: 1.45; }
    .toolbar { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
    .statusline { margin-top: 10px; display: flex; gap: 6px; align-items: center; flex-wrap: wrap; min-height: 24px; }
    .pill {
      display: inline-flex;
      align-items: center;
      max-width: 100%;
      min-height: 22px;
      padding: 2px 8px;
      border-radius: 999px;
      background: var(--soft);
      color: #344054;
      font-size: .75rem;
      font-weight: 700;
      white-space: nowrap;
    }
    .pill.ok { background: var(--teal-soft); color: #027a48; }
    .pill.error { background: var(--bad-soft); color: var(--bad); }
    .pill.running { background: var(--blue-soft); color: var(--blue); }
    .pill.warn { background: var(--amber-soft); color: var(--amber); }
    .response {
      margin-top: 8px;
      color: var(--muted);
      font-size: .82rem;
      line-height: 1.45;
      display: -webkit-box;
      -webkit-line-clamp: 3;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    .activity-list { display: flex; flex-direction: column; gap: 8px; }
    .activity-item {
      display: grid;
      grid-template-columns: 28px minmax(0, 1fr);
      gap: 8px;
      padding: 8px;
      border: 1px solid var(--border);
      border-radius: 8px;
      background: var(--panel-soft);
    }
    .step-index {
      width: 28px;
      height: 28px;
      display: grid;
      place-items: center;
      border-radius: 999px;
      background: #fff;
      border: 1px solid var(--border);
      color: #475467;
      font-size: .72rem;
      font-weight: 700;
    }
    .activity-title { font-size: .84rem; font-weight: 700; margin-bottom: 3px; overflow-wrap: anywhere; }
    .activity-detail { color: var(--muted); font-size: .78rem; line-height: 1.4; overflow-wrap: anywhere; }
    .result-grid { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(280px, .8fr); gap: 12px; align-items: start; }
    .metric-row { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 10px; }
    .result-title { font-size: 1.45rem; line-height: 1.15; margin: 0 0 8px; font-weight: 750; overflow-wrap: anywhere; }
    .result-text { color: #344054; line-height: 1.55; font-size: .95rem; overflow-wrap: anywhere; }
    .table-wrap { overflow: auto; max-height: 360px; border: 1px solid var(--border); border-radius: 8px; }
    table { width: 100%; border-collapse: collapse; font-size: .82rem; }
    th, td { padding: 9px 10px; border-bottom: 1px solid var(--border); text-align: left; vertical-align: top; }
    th { position: sticky; top: 0; background: #f8fafc; color: #475467; font-weight: 700; z-index: 1; }
    tr:last-child td { border-bottom: 0; }
    td { color: #344054; overflow-wrap: anywhere; }
    .empty {
      min-height: 96px;
      display: grid;
      place-items: center;
      color: var(--muted);
      background: var(--panel-soft);
      border: 1px dashed var(--border-strong);
      border-radius: 8px;
      text-align: center;
      padding: 16px;
      font-size: .86rem;
    }
    .mfe-frame {
      width: 100%;
      height: 560px;
      border: 0;
      background: #fff;
      display: block;
    }
    .mfe-shell { overflow: hidden; }
    .mfe-shell .panel-body { padding: 0; }
    @media (max-width: 1100px) {
      main, .result-grid { grid-template-columns: 1fr; }
      .mfe-frame { height: 70vh; min-height: 520px; }
    }
    @media (max-width: 640px) {
      header { align-items: flex-start; flex-direction: column; height: auto; padding: 12px; }
      main { padding: 8px; }
      .query { grid-template-columns: 1fr; }
      button { width: 100%; }
      .panel-header { align-items: flex-start; flex-direction: column; }
    }
  </style>
</head>
<body>
  <header>
    <h1>Agent Workbench</h1>
    <div class="toolbar meta">
      <span>MCP tools: search_wikipedia, crud_file, update_dashboard</span>
      <a href="http://127.0.0.1:5175" target="_blank">Open Prefab</a>
    </div>
  </header>
  <main>
    <section class="left-rail">
      <div class="panel composer">
        <div class="query">
          <input id="query" type="text" placeholder="Find ownership details of Tata Sons and save them..." />
          <button id="btn" onclick="runAgent()">Run</button>
        </div>
        <div id="run-meta" class="statusline"></div>
        <div id="run-query" class="meta"></div>
        <div id="response" class="response">Ready.</div>
      </div>

      <div class="panel">
        <div class="panel-header">
          <h2>Live Activity</h2>
          <span id="activity-count" class="pill">0 events</span>
        </div>
        <div class="panel-body">
          <div id="activity-list" class="activity-list"></div>
        </div>
      </div>
    </section>

    <section class="workspace">
      <div class="result-grid">
        <div class="panel">
          <div class="panel-header">
            <h2>Latest Result</h2>
            <div id="latest-meta" class="toolbar"></div>
          </div>
          <div id="latest-result" class="panel-body"></div>
        </div>

        <div class="panel">
          <div class="panel-header">
            <h2>Ownership</h2>
            <span id="ownership-count" class="pill">0 entries</span>
          </div>
          <div id="ownership" class="panel-body"></div>
        </div>
      </div>

      <div class="result-grid">
        <div class="panel">
          <div class="panel-header">
            <h2>Tool Chain</h2>
            <span id="tool-count" class="pill">0 calls</span>
          </div>
          <div id="tool-chain" class="panel-body"></div>
        </div>

        <div class="panel">
          <div class="panel-header">
            <h2>Saved Records</h2>
            <span id="record-count" class="pill">0 records</span>
          </div>
          <div id="saved-records" class="panel-body"></div>
        </div>
      </div>

      <div class="panel mfe-shell">
        <div class="panel-header">
          <h2>Prefab Dashboard</h2>
          <span class="meta">http://127.0.0.1:5175</span>
        </div>
        <div class="panel-body">
          <iframe id="prefab-mfe" class="mfe-frame" src="http://127.0.0.1:5175" title="Prefab Dashboard"></iframe>
        </div>
      </div>
    </section>
  </main>
  <script>
    const state = { polling: null, statusJson: '', resultsJson: '' };

    function esc(value) {
      return String(value ?? '').replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
      }[c]));
    }

    function text(value, fallback = 'N/A') {
      const out = String(value ?? '').trim();
      return out || fallback;
    }

    function compact(value, limit = 220) {
      const out = text(value, '');
      return out.length > limit ? out.slice(0, limit) + '...' : out;
    }

    function statusPill(status) {
      const value = text(status, 'idle');
      const cls = value === 'done' || value === 'ok' ? 'ok' : value === 'error' ? 'error' : value === 'idle' ? '' : 'running';
      return '<span class="pill ' + cls + '">' + esc(value) + '</span>';
    }

    function table(headers, rows) {
      if (!rows.length) return '<div class="empty">No data yet.</div>';
      return '<div class="table-wrap"><table><thead><tr>' +
        headers.map(h => '<th>' + esc(h.label) + '</th>').join('') +
        '</tr></thead><tbody>' +
        rows.map(row => '<tr>' + headers.map(h => '<td>' + esc(text(row[h.key], '')) + '</td>').join('') + '</tr>').join('') +
        '</tbody></table></div>';
    }

    function getLatest(results) {
      if (results && typeof results.latest === 'object' && results.latest) return results.latest;
      return results && typeof results === 'object' ? results : {};
    }

    function getRecords(results) {
      if (Array.isArray(results.records)) return results.records.filter(item => item && typeof item === 'object');
      const latest = getLatest(results);
      return latest.company || latest.raw_text || latest.source ? [latest] : [];
    }

    function getToolChain(results, latest) {
      const chain = latest.tool_chain || results.tool_chain || [];
      return Array.isArray(chain) ? chain.filter(item => item && typeof item === 'object') : [];
    }

    function eventDetail(event) {
      const bits = [];
      if (event.tool) bits.push(event.tool);
      if (event.duration_ms !== undefined && event.duration_ms !== null) bits.push(event.duration_ms + ' ms');
      if (event.detail) bits.push(compact(event.detail, 180));
      return bits.join(' | ');
    }

    async function fetchJson(url, fallback) {
      try {
        const res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) return fallback;
        return await res.json();
      } catch {
        return fallback;
      }
    }

    function renderStatus(status) {
      const events = Array.isArray(status.events) ? status.events : [];
      document.getElementById('run-meta').innerHTML =
        statusPill(status.status || 'idle') +
        '<span class="pill">Current: ' + esc(text(status.current, 'Idle')) + '</span>' +
        '<span class="pill">Events: ' + events.length + '</span>';
      document.getElementById('run-query').textContent = status.query ? 'Executed query: ' + status.query : '';
      document.getElementById('activity-count').textContent = events.length + (events.length === 1 ? ' event' : ' events');
      document.getElementById('activity-list').innerHTML = events.length ? events.slice().reverse().map(event =>
        '<div class="activity-item">' +
          '<div class="step-index">' + esc(text(event.order, '')) + '</div>' +
          '<div>' +
            '<div class="activity-title">' + esc(text(event.label, 'Step')) + ' ' + statusPill(event.status || 'running') + '</div>' +
            '<div class="activity-detail">' + esc(eventDetail(event)) + '</div>' +
          '</div>' +
        '</div>'
      ).join('') : '<div class="empty">No activity yet.</div>';
    }

    function renderResults(results) {
      const latest = getLatest(results);
      const records = getRecords(results);
      const company = latest.company && typeof latest.company === 'object' ? latest.company : {};
      const shareholders = Array.isArray(latest.shareholders) ? latest.shareholders.filter(item => item && typeof item === 'object') : [];
      const toolChain = getToolChain(results, latest);
      const rawText = text(latest.raw_text, '');
      const title = text(company.name, rawText ? 'Research Result' : '');
      const description = text(company.description, rawText || 'No result saved yet.');

      document.getElementById('latest-meta').innerHTML =
        (latest.source ? '<span class="pill">Source: ' + esc(latest.source) + '</span>' : '') +
        '<span class="pill">Saved: ' + records.length + '</span>';

      document.getElementById('latest-result').innerHTML = title
        ? '<h2 class="result-title">' + esc(title) + '</h2>' +
          '<p class="result-text">' + esc(description) + '</p>' +
          '<div class="metric-row">' +
            '<span class="pill">Type: ' + esc(text(company.type)) + '</span>' +
            '<span class="pill">Founded: ' + esc(text(company.founded)) + '</span>' +
            '<span class="pill">Country: ' + esc(text(company.country)) + '</span>' +
          '</div>'
        : '<div class="empty">Run a query to create the first saved result.</div>';

      document.getElementById('ownership-count').textContent = shareholders.length + (shareholders.length === 1 ? ' entry' : ' entries');
      document.getElementById('ownership').innerHTML = table(
        [{ key: 'name', label: 'Shareholder' }, { key: 'percentage', label: 'Ownership %' }],
        shareholders.map(item => ({ name: item.name, percentage: item.percentage }))
      );

      document.getElementById('tool-count').textContent = toolChain.length + (toolChain.length === 1 ? ' call' : ' calls');
      document.getElementById('tool-chain').innerHTML = table(
        [
          { key: 'order', label: '#' },
          { key: 'tool', label: 'Tool' },
          { key: 'status', label: 'Status' },
          { key: 'duration_ms', label: 'Duration ms' },
          { key: 'result', label: 'Result' }
        ],
        toolChain.map(item => ({
          order: item.order,
          tool: item.tool,
          status: item.status,
          duration_ms: item.duration_ms,
          result: compact(item.result_preview, 160)
        }))
      );

      const sortedRecords = records.slice().sort((a, b) => text(b.timestamp, '').localeCompare(text(a.timestamp, '')));
      document.getElementById('record-count').textContent = sortedRecords.length + (sortedRecords.length === 1 ? ' record' : ' records');
      document.getElementById('saved-records').innerHTML = table(
        [
          { key: 'timestamp', label: 'Timestamp' },
          { key: 'name', label: 'Topic' },
          { key: 'type', label: 'Type' },
          { key: 'source', label: 'Source' }
        ],
        sortedRecords.map(record => {
          const itemCompany = record.company && typeof record.company === 'object' ? record.company : {};
          return {
            timestamp: record.timestamp,
            name: text(itemCompany.name, 'Untitled result'),
            type: itemCompany.type,
            source: record.source
          };
        })
      );
    }

    async function refreshWorkbench() {
      const [status, results] = await Promise.all([
        fetchJson('/api/status', { status: 'idle', current: 'Idle', events: [] }),
        fetchJson('/api/results', {})
      ]);
      const nextStatusJson = JSON.stringify(status);
      const nextResultsJson = JSON.stringify(results);
      if (nextStatusJson !== state.statusJson) {
        state.statusJson = nextStatusJson;
        renderStatus(status);
      }
      if (nextResultsJson !== state.resultsJson) {
        state.resultsJson = nextResultsJson;
        renderResults(results);
      }
    }

    async function runAgent() {
      const query = document.getElementById('query').value.trim();
      if (!query) return;
      const btn = document.getElementById('btn');
      const response = document.getElementById('response');
      btn.disabled = true;
      response.textContent = 'Running...';
      refreshWorkbench();
      try {
        const res = await fetch('/query', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query })
        });
        const data = await res.json();
        response.textContent = data.result ?? data.error ?? 'Done.';
        if (res.ok && data.result) {
          document.getElementById('query').value = '';
        }
      } catch (e) {
        response.textContent = 'Error. Check the agent terminal.';
      }
      btn.disabled = false;
      refreshWorkbench();
    }

    document.getElementById('query').addEventListener('keydown', e => { if (e.key === 'Enter') runAgent(); });
    refreshWorkbench();
    state.polling = window.setInterval(refreshWorkbench, 1500);
  </script>
</body>
</html>`);
});

app.options("/query", (_req, res) => res.sendStatus(204));

app.get("/api/status", async (_req, res) => {
  const status = await readJsonFile(
    path.join(projectRoot, "data/agent-status.json"),
    { status: "idle", current: "Idle", events: [] }
  );
  res.json(status);
});

app.get("/api/results", async (_req, res) => {
  const results = await readJsonFile(path.join(projectRoot, "data/results.json"), {});
  res.json(results);
});

app.post("/query", async (req, res) => {
  const { query } = req.body as { query?: string };
  if (!query) {
    res.status(400).json({ error: "query is required" });
    return;
  }

  const progress = createProgressReporter(
    query,
    path.join(projectRoot, "data/agent-status.json")
  );
  await progress.start();

  try {
    const result = await runAgent(
      query,
      mcpManager,
      mergedTools,
      path.join(projectRoot, "data/results.json"),
      progress.report
    );
    await progress.complete(result);
    res.json({ result });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await progress.fail(message);
    res.status(500).json({ error: message });
  }
});

app.get("/health", (_req, res) => res.json({ status: "ok", tools: mergedTools.length }));

const PORT = Number(process.env.PORT ?? "3000");
initMcpServers()
  .then(() => {
    app.listen(PORT, () => console.log(`Agent listening on http://localhost:${PORT}`));
  })
  .catch((err) => {
    console.error("Failed to init MCP servers:", err);
    process.exit(1);
  });
