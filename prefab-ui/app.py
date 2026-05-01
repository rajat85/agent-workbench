import json
import os
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

from prefab_ui.app import PrefabApp
from prefab_ui.components import (
    Badge,
    Button,
    Card,
    Column,
    Div,
    Grid,
    Heading,
    Input,
    Row,
    Text,
)

PROJECT_ROOT = Path(__file__).parent.parent
DATA_FILE = PROJECT_ROOT / "data" / "results.json"
STATUS_FILE = PROJECT_ROOT / "data" / "agent-status.json"
AGENT_URL = os.environ.get("AGENT_URL", "http://127.0.0.1:3000")

WORKBENCH_STYLE = """
  #root {
    max-width: none !important;
    margin: 0 !important;
    padding: 0 !important;
  }

  body {
    margin: 0;
    background: #f4f6f8;
    color: #101828;
  }

  .pf-app-root.workbench-root {
    min-height: 100vh;
    background: #f4f6f8;
    padding: 0;
    letter-spacing: 0;
  }

  .workbench-shell {
    min-height: 100vh;
  }

  .workbench-header {
    position: sticky;
    top: 0;
    z-index: 10;
    min-height: 52px;
    padding: 0 18px;
    background: rgba(255, 255, 255, 0.94);
    border-bottom: 1px solid #d8dee8;
    backdrop-filter: blur(10px);
  }

  .workbench-header h1 {
    font-size: 1rem;
    line-height: 1.2;
    margin: 0;
    font-weight: 750;
  }

  .header-tools {
    gap: 8px;
    flex-wrap: wrap;
  }

  .workbench-grid {
    display: grid;
    grid-template-columns: minmax(320px, 380px) minmax(0, 1fr);
    gap: 12px;
    padding: 12px;
    align-items: start;
  }

  .left-rail,
  .workspace {
    min-width: 0;
  }

  .workspace-grid {
    display: grid;
    grid-template-columns: minmax(0, 1.2fr) minmax(280px, 0.8fr);
    gap: 12px;
    align-items: start;
  }

  .workbench-card {
    border: 1px solid #d8dee8;
    border-radius: 8px;
    background: #ffffff;
    box-shadow: 0 1px 2px rgba(16, 24, 40, 0.06);
    overflow: hidden;
  }

  .composer-card {
    padding: 12px;
  }

  .card-header {
    min-height: 42px;
    padding: 10px 12px;
    border-bottom: 1px solid #d8dee8;
  }

  .card-header h2 {
    font-size: 0.95rem;
    line-height: 1.2;
    margin: 0;
    font-weight: 750;
  }

  .card-body {
    padding: 12px;
  }

  .composer-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 8px;
    align-items: center;
  }

  #agent-query {
    height: 42px;
    width: 100%;
    border: 1px solid #c3ccda;
    border-radius: 8px;
    background: #ffffff;
    padding: 0 12px;
    font-size: 0.94rem;
    outline: none;
  }

  #agent-query:focus {
    border-color: #7aa7d9;
    box-shadow: 0 0 0 3px rgba(23, 92, 211, 0.10);
  }

  #run-button {
    min-width: 76px;
    height: 42px;
    border-radius: 8px;
    font-weight: 750;
  }

  .meta-line,
  .response-line,
  .muted-copy {
    color: #667085;
    font-size: 0.82rem;
    line-height: 1.45;
  }

  .response-line {
    display: -webkit-box;
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .chip-row {
    display: flex;
    gap: 6px;
    align-items: center;
    flex-wrap: wrap;
    min-height: 24px;
  }

  .chip {
    display: inline-flex;
    align-items: center;
    max-width: 100%;
    min-height: 22px;
    padding: 2px 8px;
    border-radius: 999px;
    background: #eef3f8;
    color: #344054;
    font-size: 0.75rem;
    font-weight: 750;
    line-height: 1.25;
    white-space: nowrap;
  }

  .chip.ok {
    background: #ecfdf3;
    color: #027a48;
  }

  .chip.error {
    background: #fef3f2;
    color: #b42318;
  }

  .chip.running {
    background: #eff8ff;
    color: #175cd3;
  }

  .activity-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .activity-item {
    display: grid;
    grid-template-columns: 28px minmax(0, 1fr);
    gap: 8px;
    padding: 8px;
    border: 1px solid #d8dee8;
    border-radius: 8px;
    background: #f8fafc;
  }

  .step-index {
    width: 28px;
    height: 28px;
    display: grid;
    place-items: center;
    border-radius: 999px;
    background: #ffffff;
    border: 1px solid #d8dee8;
    color: #475467;
    font-size: 0.72rem;
    font-weight: 750;
  }

  .activity-title {
    display: flex;
    gap: 6px;
    align-items: center;
    flex-wrap: wrap;
    font-size: 0.84rem;
    font-weight: 750;
    margin-bottom: 3px;
    overflow-wrap: anywhere;
  }

  .activity-detail {
    color: #667085;
    font-size: 0.78rem;
    line-height: 1.4;
    overflow-wrap: anywhere;
  }

  .result-title {
    font-size: 1.45rem;
    line-height: 1.15;
    margin: 0 0 8px;
    font-weight: 800;
    overflow-wrap: anywhere;
  }

  .result-text {
    color: #344054;
    line-height: 1.55;
    font-size: 0.95rem;
    overflow-wrap: anywhere;
  }

  .metric-row {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
    margin-top: 10px;
  }

  .table-wrap {
    overflow: auto;
    max-height: 360px;
    border: 1px solid #d8dee8;
    border-radius: 8px;
  }

  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.82rem;
  }

  th,
  td {
    padding: 9px 10px;
    border-bottom: 1px solid #d8dee8;
    text-align: left;
    vertical-align: top;
  }

  th {
    position: sticky;
    top: 0;
    background: #f8fafc;
    color: #475467;
    font-weight: 750;
    z-index: 1;
  }

  tr:last-child td {
    border-bottom: 0;
  }

  td {
    color: #344054;
    overflow-wrap: anywhere;
  }

  .empty-state {
    min-height: 96px;
    display: grid;
    place-items: center;
    color: #667085;
    background: #f8fafc;
    border: 1px dashed #c3ccda;
    border-radius: 8px;
    text-align: center;
    padding: 16px;
    font-size: 0.86rem;
  }

  @media (max-width: 1100px) {
    .workbench-grid,
    .workspace-grid {
      grid-template-columns: 1fr;
    }
  }

  @media (max-width: 640px) {
    .workbench-header {
      align-items: flex-start;
      flex-direction: column;
      gap: 8px;
      height: auto;
      padding: 12px;
    }

    .workbench-grid {
      padding: 8px;
    }

    .composer-row {
      grid-template-columns: 1fr;
    }

    #run-button {
      width: 100%;
    }
  }
"""

WORKBENCH_SCRIPT = """
  <script>
    (() => {
      const state = { polling: null, statusJson: "", resultsJson: "", bound: false };
      const slots = {
        query: ["agent-query", "js-agent-query"],
        runButton: ["run-button", "js-run-button"],
        runMeta: ["run-meta", "js-run-meta"],
        runQuery: ["run-query", "js-run-query"],
        response: ["response", "js-response"],
        activityCount: ["activity-count", "js-activity-count"],
        activityList: ["activity-list", "js-activity-list"],
        latestMeta: ["latest-meta", "js-latest-meta"],
        latestResult: ["latest-result", "js-latest-result"],
        toolCount: ["tool-count", "js-tool-count"],
        toolChain: ["tool-chain", "js-tool-chain"],
        recordCount: ["record-count", "js-record-count"],
        savedRecords: ["saved-records", "js-saved-records"]
      };

      function byId(id) {
        return document.getElementById(id);
      }

      function slot(name) {
        const [id, className] = slots[name];
        return byId(id) || document.querySelector("." + className);
      }

      function queryInput() {
        return slot("query")
          || document.querySelector('input[name="agent_query"]')
          || document.querySelector('input[placeholder*="ownership"]')
          || document.querySelector(".composer-card input")
          || document.querySelector("input");
      }

      function runButton() {
        return slot("runButton")
          || Array.from(document.querySelectorAll("button")).find(button => text(button.textContent, "").includes("Run"));
      }

      function setHtml(name, html) {
        const target = slot(name);
        if (target) target.innerHTML = html;
      }

      function setText(name, value) {
        const target = slot(name);
        if (target) target.textContent = value;
      }

      function showBridgeError(message) {
        setText("response", message);
        console.error(message);
      }

      function esc(value) {
        return String(value ?? "").replace(/[&<>"']/g, c => ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;"
        }[c]));
      }

      function text(value, fallback = "N/A") {
        const out = String(value ?? "").trim();
        return out || fallback;
      }

      function compact(value, limit = 220) {
        const out = text(value, "");
        return out.length > limit ? out.slice(0, limit) + "..." : out;
      }

      function chip(label, className = "") {
        return '<span class="chip ' + className + '">' + esc(label) + '</span>';
      }

      function statusChip(status) {
        const value = text(status, "idle");
        const className = value === "done" || value === "ok"
          ? "ok"
          : value === "error"
            ? "error"
            : value === "idle"
              ? ""
              : "running";
        return chip(value, className);
      }

      function table(headers, rows) {
        if (!rows.length) {
          return '<div class="empty-state">No data yet.</div>';
        }

        return '<div class="table-wrap"><table><thead><tr>' +
          headers.map(h => '<th>' + esc(h.label) + '</th>').join("") +
          '</tr></thead><tbody>' +
          rows.map(row => '<tr>' +
            headers.map(h => '<td>' + esc(text(row[h.key], "")) + '</td>').join("") +
          '</tr>').join("") +
          '</tbody></table></div>';
      }

      function getLatest(results) {
        if (results && typeof results.latest === "object" && results.latest) {
          return results.latest;
        }
        return results && typeof results === "object" ? results : {};
      }

      function getRecords(results) {
        if (Array.isArray(results.records)) {
          return results.records.filter(item => item && typeof item === "object");
        }

        const latest = getLatest(results);
        return latest.company || latest.raw_text || latest.source ? [latest] : [];
      }

      function getToolChain(results, latest) {
        const chain = latest.tool_chain || results.tool_chain || [];
        return Array.isArray(chain) ? chain.filter(item => item && typeof item === "object") : [];
      }

      function eventDetail(event) {
        const bits = [];
        if (event.tool) bits.push(event.tool);
        if (event.duration_ms !== undefined && event.duration_ms !== null) {
          bits.push(event.duration_ms + " ms");
        }
        if (event.detail) bits.push(compact(event.detail, 180));
        return bits.join(" | ");
      }

      async function fetchJson(url, fallback) {
        try {
          const res = await fetch(url, { cache: "no-store" });
          if (!res.ok) return fallback;
          return await res.json();
        } catch (_error) {
          return fallback;
        }
      }

      function renderStatus(status) {
        const events = Array.isArray(status.events) ? status.events : [];
        setHtml("runMeta",
          statusChip(status.status || "idle") +
          chip("Current: " + text(status.current, "Idle")) +
          chip("Events: " + events.length)
        );
        setText("runQuery", status.query ? "Executed query: " + status.query : "");
        setText("activityCount", events.length + (events.length === 1 ? " event" : " events"));
        setHtml("activityList", events.length
          ? events.slice().reverse().map(event =>
              '<div class="activity-item">' +
                '<div class="step-index">' + esc(text(event.order, "")) + '</div>' +
                '<div>' +
                  '<div class="activity-title">' +
                    '<span>' + esc(text(event.label, "Step")) + '</span>' +
                    statusChip(event.status || "running") +
                  '</div>' +
                  '<div class="activity-detail">' + esc(eventDetail(event)) + '</div>' +
                '</div>' +
              '</div>'
            ).join("")
          : '<div class="empty-state">No activity yet.</div>'
        );
      }

      function renderResults(results) {
        const latest = getLatest(results);
        const records = getRecords(results);
        const company = latest.company && typeof latest.company === "object" ? latest.company : {};
        const toolChain = getToolChain(results, latest);
        const rawText = text(latest.raw_text, "");
        const title = text(company.name, rawText ? "Research Result" : "");
        const description = text(company.description, rawText || "No result saved yet.");

        setHtml("latestMeta",
          (latest.source ? chip("Source: " + latest.source) : "") +
          chip("Saved: " + records.length)
        );

        setHtml("latestResult", title
          ? '<h2 class="result-title">' + esc(title) + '</h2>' +
            '<p class="result-text">' + esc(description) + '</p>' +
            '<div class="metric-row">' +
              chip("Type: " + text(company.type)) +
              chip("Founded: " + text(company.founded)) +
              chip("Country: " + text(company.country)) +
            '</div>'
          : '<div class="empty-state">Run a query to create the first saved result.</div>'
        );

        setText("toolCount", toolChain.length + (toolChain.length === 1 ? " call" : " calls"));
        setHtml("toolChain", table(
          [
            { key: "order", label: "#" },
            { key: "tool", label: "Tool" },
            { key: "status", label: "Status" },
            { key: "duration_ms", label: "Duration ms" },
            { key: "result", label: "Result" }
          ],
          toolChain.map(item => ({
            order: item.order,
            tool: item.tool,
            status: item.status,
            duration_ms: item.duration_ms,
            result: compact(item.result_preview, 160)
          }))
        ));

        const sortedRecords = records.slice().sort((a, b) => text(b.timestamp, "").localeCompare(text(a.timestamp, "")));
        setText("recordCount", sortedRecords.length + (sortedRecords.length === 1 ? " record" : " records"));
        setHtml("savedRecords", table(
          [
            { key: "timestamp", label: "Timestamp" },
            { key: "name", label: "Topic" },
            { key: "type", label: "Type" },
            { key: "source", label: "Source" }
          ],
          sortedRecords.map(record => {
            const itemCompany = record.company && typeof record.company === "object" ? record.company : {};
            return {
              timestamp: record.timestamp,
              name: text(itemCompany.name, "Untitled result"),
              type: itemCompany.type,
              source: record.source
            };
          })
        ));
      }

      async function refreshWorkbench() {
        const [status, results] = await Promise.all([
          fetchJson("/status", { status: "idle", current: "Idle", events: [] }),
          fetchJson("/results", {})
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
        const input = queryInput();
        const button = runButton();
        if (!input || !button) {
          showBridgeError("UI bridge is still loading. Refresh the page once.");
          return;
        }
        const query = input.value.trim();
        if (!query) return;

        button.disabled = true;
        setText("response", "Running...");
        await refreshWorkbench();

        try {
          const res = await fetch("/query", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ query })
          });
          const data = await res.json();
          setText("response", data.result ?? data.error ?? "Done.");
          if (res.ok && data.result) {
            input.value = "";
          }
        } catch (_error) {
          setText("response", "Error. Check that the agent backend is running on port 3000.");
        }

        button.disabled = false;
        await refreshWorkbench();
      }

      function boot() {
        if (!queryInput() || !runButton()) {
          window.setTimeout(boot, 50);
          return;
        }

        if (!state.bound) {
          state.bound = true;
          document.addEventListener("click", event => {
            const target = event.target instanceof Element
              ? event.target.closest("#run-button, .js-run-button, button")
              : null;
            if (target && text(target.textContent, "").includes("Run")) runAgent();
          });
          document.addEventListener("keydown", event => {
            if (event.key === "Enter" && event.target === queryInput()) runAgent();
          });
        }

        refreshWorkbench();
        if (!state.polling) state.polling = window.setInterval(refreshWorkbench, 1500);
      }

      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", boot);
      } else {
        boot();
      }
    })();
  </script>
"""


def load_json(path: Path) -> dict:
    try:
        with open(path) as f:
            data = json.load(f)
            return data if isinstance(data, dict) else {}
    except (FileNotFoundError, json.JSONDecodeError, OSError):
        return {}


def load_data() -> dict:
    return load_json(DATA_FILE)


def load_status() -> dict:
    return load_json(STATUS_FILE)


def file_version(path: Path) -> str:
    if not path.exists():
        return "missing"
    stat = path.stat()
    return f"{stat.st_mtime_ns}:{stat.st_size}"


def data_version() -> str:
    return file_version(DATA_FILE)


def agent_status() -> str:
    status = load_status().get("status", "idle")
    return status if isinstance(status, str) else "idle"


def send_json(handler: BaseHTTPRequestHandler, status: int, payload: dict) -> None:
    body = json.dumps(payload).encode("utf-8")
    handler.send_response(status)
    handler.send_header("Content-Type", "application/json")
    handler.send_header("Cache-Control", "no-store")
    handler.send_header("Content-Length", str(len(body)))
    handler.end_headers()
    handler.wfile.write(body)


def build_app() -> PrefabApp:
    with Column(gap=0, css_class="workbench-shell") as view:
        with Row(
            css_class="workbench-header",
            align="center",
            justify="between",
        ):
            Heading("Agent Workbench", level=1)
            with Row(css_class="header-tools", align="center"):
                Badge("Prefab UI", variant="outline")
                Badge("MCP tools: 3", variant="outline")

        with Grid(css_class="workbench-grid"):
            with Column(gap=3, css_class="left-rail"):
                with Card(css_class="workbench-card composer-card"):
                    with Row(css_class="composer-row"):
                        Input(
                            id="agent-query",
                            name="agent_query",
                            css_class="js-agent-query",
                            placeholder="Find ownership details of Tata Sons and save them...",
                        )
                        Button(
                            "Run",
                            id="run-button",
                            icon="play",
                            buttonType="button",
                            css_class="js-run-button",
                        )
                    Div(id="run-meta", css_class="chip-row mt-3 js-run-meta")
                    Text("", id="run-query", css_class="meta-line mt-1 js-run-query")
                    Text("Ready.", id="response", css_class="response-line mt-2 js-response")

                with Card(css_class="workbench-card"):
                    with Row(css_class="card-header", align="center", justify="between"):
                        Heading("Live Activity", level=2)
                        Badge(
                            "0 events",
                            id="activity-count",
                            variant="outline",
                            css_class="js-activity-count",
                        )
                    with Div(css_class="card-body"):
                        Div(id="activity-list", css_class="activity-list js-activity-list")

            with Column(gap=3, css_class="workspace"):
                with Card(css_class="workbench-card"):
                    with Row(css_class="card-header", align="center", justify="between"):
                        Heading("Latest Result", level=2)
                        Div(id="latest-meta", css_class="chip-row js-latest-meta")
                    with Div(css_class="card-body"):
                        Div(id="latest-result", css_class="js-latest-result")

                with Grid(css_class="workspace-grid"):
                    with Card(css_class="workbench-card"):
                        with Row(css_class="card-header", align="center", justify="between"):
                            Heading("Tool Chain", level=2)
                            Badge("0 calls", id="tool-count", variant="outline", css_class="js-tool-count")
                        with Div(css_class="card-body"):
                            Div(id="tool-chain", css_class="js-tool-chain")

                    with Card(css_class="workbench-card"):
                        with Row(css_class="card-header", align="center", justify="between"):
                            Heading("Saved Records", level=2)
                            Badge(
                                "0 records",
                                id="record-count",
                                variant="outline",
                                css_class="js-record-count",
                            )
                        with Div(css_class="card-body"):
                            Div(id="saved-records", css_class="js-saved-records")

                with Card(css_class="workbench-card"):
                    with Div(css_class="card-body"):
                        Text(
                            "This Prefab UI calls the agent backend, which routes work through the local MCP server.",
                            css_class="muted-copy",
                        )

    return PrefabApp(
        title="Agent Workbench",
        view=view,
        css_class="workbench-root",
        state={},
        stylesheets=[WORKBENCH_STYLE],
    )


app = build_app()


def render_html() -> str:
    return build_app().html().replace("</body>", f"{WORKBENCH_SCRIPT}\n</body>")


class DashboardHandler(BaseHTTPRequestHandler):
    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.end_headers()

    def do_GET(self) -> None:
        route = urlparse(self.path).path

        if route == "/data-version":
            send_json(self, 200, {"version": data_version(), "status": agent_status()})
            return

        if route == "/status":
            status = load_status() or {"status": "idle", "current": "Idle", "events": []}
            send_json(self, 200, status)
            return

        if route == "/results":
            send_json(self, 200, load_data())
            return

        html = render_html().encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(html)))
        self.end_headers()
        self.wfile.write(html)

    def do_POST(self) -> None:
        route = urlparse(self.path).path
        if route != "/query":
            send_json(self, 404, {"error": "not found"})
            return

        length = int(self.headers.get("Content-Length", "0"))
        body = self.rfile.read(length)
        request = urllib.request.Request(
            f"{AGENT_URL}/query",
            data=body,
            headers={"Content-Type": "application/json"},
            method="POST",
        )

        try:
            with urllib.request.urlopen(request, timeout=300) as response:
                payload = response.read()
                self.send_response(response.status)
                self.send_header("Content-Type", response.headers.get("Content-Type", "application/json"))
                self.send_header("Cache-Control", "no-store")
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)
        except urllib.error.HTTPError as error:
            payload = error.read() or json.dumps({"error": str(error)}).encode("utf-8")
            self.send_response(error.code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
        except urllib.error.URLError as error:
            send_json(self, 502, {"error": f"Agent backend unavailable: {error.reason}"})

    def log_message(self, format: str, *args: object) -> None:
        pass


def serve() -> None:
    port = int(os.environ.get("PREFAB_PORT", "5175"))
    server = ThreadingHTTPServer(("127.0.0.1", port), DashboardHandler)
    print(f"Agent Workbench listening on http://127.0.0.1:{port}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    serve()
