import json
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from prefab_ui.app import PrefabApp
from prefab_ui.components import (
    Badge,
    Card,
    Column,
    DataTable,
    DataTableColumn,
    Heading,
    Row,
    Text,
)
from prefab_ui.components.charts import BarChart, ChartSeries

DATA_FILE = Path(__file__).parent.parent / "data" / "results.json"
STATUS_FILE = Path(__file__).parent.parent / "data" / "agent-status.json"
REFRESH_SCRIPT = """
  <script>
    (() => {
      let lastVersion = null;

      async function checkForDashboardUpdate() {
        try {
          const response = await fetch("/data-version", { cache: "no-store" });
          const { version } = await response.json();

          if (lastVersion === null) {
            lastVersion = version;
            return;
          }

          if (version !== lastVersion) {
            window.location.reload();
          }
        } catch (_error) {
          // Keep the dashboard usable if the lightweight poll fails.
        }
      }

      checkForDashboardUpdate();
      window.setInterval(checkForDashboardUpdate, 1500);
    })();
  </script>
"""


def load_json(path: Path) -> dict:
    if path.exists():
        with open(path) as f:
            return json.load(f)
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
    return f"results={file_version(DATA_FILE)};status={file_version(STATUS_FILE)}"


def get_latest(data: dict) -> dict:
    latest = data.get("latest")
    return latest if isinstance(latest, dict) else data


def get_records(data: dict) -> list[dict]:
    records = data.get("records", [])
    if isinstance(records, list) and records:
        return [record for record in records if isinstance(record, dict)]
    if data.get("company") or data.get("raw_text") or data.get("source"):
        return [data]
    return []


def timestamp_key(record: dict) -> str:
    timestamp = record.get("timestamp", "")
    return timestamp if isinstance(timestamp, str) else ""


def as_list(value: object) -> list:
    return value if isinstance(value, list) else []


def compact_json(value: object, limit: int = 180) -> str:
    text = json.dumps(value, ensure_ascii=False, default=str)
    return text if len(text) <= limit else f"{text[:limit]}..."


def compact_text(value: object, limit: int = 220) -> str:
    text = text_value(value, "")
    return text if len(text) <= limit else f"{text[:limit]}..."


def text_value(value: object, fallback: str = "N/A") -> str:
    if value is None:
        return fallback
    text = str(value).strip()
    return text if text else fallback


def build_app() -> PrefabApp:
    stored_data = load_data()
    status_data = load_status()
    data = get_latest(stored_data)
    records = get_records(stored_data)
    tool_chain = as_list(data.get("tool_chain") or stored_data.get("tool_chain"))
    company = data.get("company", {})
    company = company if isinstance(company, dict) else {}
    shareholders = data.get("shareholders", [])
    shareholders = shareholders if isinstance(shareholders, list) else []
    raw_text = text_value(data.get("raw_text"), "")

    chart_data = [
        {"shareholder": s.get("name", ""), "percentage": s.get("percentage", 0)}
        for s in shareholders
        if isinstance(s, dict)
    ]
    history_rows = []
    for record in sorted(records, key=timestamp_key, reverse=True):
        record_company = record.get("company", {})
        record_company = record_company if isinstance(record_company, dict) else {}
        history_rows.append(
            {
                "timestamp": text_value(record.get("timestamp"), ""),
                "name": text_value(record_company.get("name"), "Untitled result"),
                "type": text_value(record_company.get("type")),
                "source": text_value(record.get("source")),
            }
        )
    tool_rows = []
    for step in tool_chain:
        if not isinstance(step, dict):
            continue
        tool_rows.append(
            {
                "order": text_value(step.get("order"), ""),
                "tool": text_value(step.get("tool"), ""),
                "status": text_value(step.get("status"), ""),
                "duration_ms": text_value(step.get("duration_ms"), ""),
                "arguments": compact_json(step.get("arguments", {})),
                "result": text_value(step.get("result_preview"), ""),
            }
        )
    activity_rows = []
    for event in as_list(status_data.get("events")):
        if not isinstance(event, dict):
            continue
        activity_rows.append(
            {
                "order": text_value(event.get("order"), ""),
                "status": text_value(event.get("status"), ""),
                "step": text_value(event.get("label"), ""),
                "tool": text_value(event.get("tool"), ""),
                "duration_ms": text_value(event.get("duration_ms"), ""),
                "detail": compact_text(event.get("detail"), 240),
            }
        )

    with Column(gap=6, css_class="p-6 max-w-4xl mx-auto") as view:
        Heading("Research Dashboard")
        Text(
            "Submit queries at http://localhost:3000 — then refresh this page to see results.",
            css_class="text-sm text-gray-400",
        )

        if status_data:
            with Card(css_class="p-4 mt-4"):
                Heading("Live Agent Activity", level=2)
                with Row(gap=2, css_class="mt-2"):
                    Badge(f"Status: {text_value(status_data.get('status'), 'idle')}", variant="outline")
                    Badge(f"Current: {text_value(status_data.get('current'), 'Idle')}", variant="outline")
                if status_data.get("query"):
                    Text(f"Query: {text_value(status_data.get('query'))}", css_class="text-sm")
                if activity_rows:
                    DataTable(
                        columns=[
                            DataTableColumn(key="order", header="#", sortable=True),
                            DataTableColumn(key="status", header="Status", sortable=True),
                            DataTableColumn(key="step", header="Step", sortable=True),
                            DataTableColumn(key="tool", header="Tool", sortable=True),
                            DataTableColumn(
                                key="duration_ms",
                                header="Duration ms",
                                sortable=True,
                                align="right",
                            ),
                            DataTableColumn(key="detail", header="Detail"),
                        ],
                        rows=activity_rows,
                        search=True,
                    )

        if company:
            with Card(css_class="p-4 mt-4"):
                Heading(text_value(company.get("name"), "Untitled result"), level=2)
                Text(text_value(company.get("description"), raw_text or "No description available."))
                with Row(gap=2, css_class="mt-2"):
                    Badge(f"Type: {text_value(company.get('type'))}", variant="outline")
                    Badge(f"Founded: {text_value(company.get('founded'))}", variant="outline")
                    Badge(f"Country: {text_value(company.get('country'))}", variant="outline")
                    Badge(f"Saved records: {len(records)}", variant="outline")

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
                        ),
                    ],
                    rows=shareholders,
                    search=True,
                )

        elif raw_text:
            with Card(css_class="p-4 mt-4"):
                Heading("Research Result", level=2)
                Text(raw_text)

        elif not data:
            Text("No results yet. Run a query at http://localhost:3000", css_class="text-gray-400")

        if tool_rows:
            with Card(css_class="p-4"):
                Heading("Agent Tool Chain", level=3)
                DataTable(
                    columns=[
                        DataTableColumn(key="order", header="#", sortable=True),
                        DataTableColumn(key="tool", header="Tool", sortable=True),
                        DataTableColumn(key="status", header="Status", sortable=True),
                        DataTableColumn(
                            key="duration_ms",
                            header="Duration ms",
                            sortable=True,
                            align="right",
                        ),
                        DataTableColumn(key="arguments", header="Arguments"),
                        DataTableColumn(key="result", header="Result"),
                    ],
                    rows=tool_rows,
                    search=True,
                )

        if history_rows:
            with Card(css_class="p-4"):
                Heading("Saved Records", level=3)
                DataTable(
                    columns=[
                        DataTableColumn(key="timestamp", header="Timestamp", sortable=True),
                        DataTableColumn(key="name", header="Topic", sortable=True),
                        DataTableColumn(key="type", header="Type", sortable=True),
                        DataTableColumn(key="source", header="Source", sortable=True),
                    ],
                    rows=history_rows,
                    search=True,
                )

        if data.get("source"):
            Text(f"Source: {text_value(data.get('source'))}", css_class="text-xs text-gray-400 mt-4")

    return PrefabApp(title="Research Dashboard", view=view, state={})


app = build_app()


def render_html() -> str:
    return build_app().html().replace("</body>", f"{REFRESH_SCRIPT}\n</body>")


class DashboardHandler(BaseHTTPRequestHandler):
    def do_GET(self) -> None:
        if self.path == "/data-version":
            payload = json.dumps({"version": data_version()}).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            return

        html = render_html().encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(html)))
        self.end_headers()
        self.wfile.write(html)

    def log_message(self, format: str, *args: object) -> None:
        pass


def serve() -> None:
    port = int(os.environ.get("PREFAB_PORT", "5175"))
    server = ThreadingHTTPServer(("127.0.0.1", port), DashboardHandler)
    print(f"Research Dashboard listening on http://127.0.0.1:{port}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    serve()
