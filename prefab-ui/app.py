import json
import sys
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
    Button,
)
from prefab_ui.components.charts import BarChart, ChartSeries
from prefab_ui.actions import Fetch, SetState
from prefab_ui.rx import RESULT

DATA_FILE = Path(__file__).parent.parent / "data" / "results.json"

_dashboard_data: dict = {}
_dashboard_lock = threading.Lock()


def build_app(data: dict) -> PrefabApp:
    company = data.get("company", {})
    shareholders = data.get("shareholders", [])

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
                        ),
                    ],
                    rows=shareholders,
                    search=True,
                )

        if data.get("source"):
            Text(f"Source: {data['source']} | Saved to: {data.get('_file', 'results.json')}")

    initial_state = {
        "query": "",
        "status": "Data loaded" if company else "Enter a query above to start",
        "agent_result": None,
    }

    return PrefabApp(title="Research Dashboard", view=view, state=initial_state)


api = FastAPI()

@api.get("/", response_class=HTMLResponse)
def index():
    with _dashboard_lock:
        data = dict(_dashboard_data)
    if not data and DATA_FILE.exists():
        with open(DATA_FILE) as f:
            data = json.load(f)
    return HTMLResponse(build_app(data).html())


mcp = FastMCP("prefab-ui-server")

@mcp.tool
def update_dashboard(data: dict) -> str:
    """Update the Prefab dashboard with new research data. Call this after saving results."""
    with _dashboard_lock:
        _dashboard_data.clear()
        _dashboard_data.update(data)
    return "Dashboard updated"


if __name__ == "__main__":
    if "--mcp" in sys.argv:
        mcp.run(transport="stdio")
    else:
        import uvicorn
        uvicorn.run(api, host="127.0.0.1", port=5175)
