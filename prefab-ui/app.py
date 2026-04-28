import json
import sys
from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import HTMLResponse, JSONResponse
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


def read_data() -> dict:
    if DATA_FILE.exists():
        with open(DATA_FILE) as f:
            return json.load(f)
    return {}


def build_app(data: dict) -> PrefabApp:
    company = data.get("company", {})
    shareholders = data.get("shareholders", [])
    raw_text = data.get("raw_text", "")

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
                            SetState("status", "Done — refreshing..."),
                            SetState("agent_result", RESULT),
                            # Poll /data to show updated results
                            Fetch.get(
                                "http://localhost:5175/data",
                                on_success=SetState("live_data", RESULT),
                            ),
                        ],
                        on_error=SetState("status", "Error — check agent logs"),
                    ),
                ],
            )

        Badge("{{ status }}", variant="secondary")

        # Show agent final text response
        Text("{{ agent_result.result }}", css_class="text-sm text-gray-600")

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

        elif raw_text:
            with Card(css_class="p-4"):
                Heading("Research Result", level=2)
                Text(raw_text)

        if data.get("source"):
            Text(f"Source: {data['source']} | Saved to: {data.get('_file', 'results.json')}")

    initial_state = {
        "query": "",
        "status": "Data loaded" if (company or raw_text) else "Enter a query above to start",
        "agent_result": None,
        "live_data": None,
    }

    return PrefabApp(title="Research Dashboard", view=view, state=initial_state)


api = FastAPI()


@api.get("/", response_class=HTMLResponse)
def index():
    return HTMLResponse(build_app(read_data()).html())


@api.get("/data", response_class=JSONResponse)
def get_data():
    """Returns current results.json — polled by the UI after agent completes."""
    return JSONResponse(read_data())


# FastMCP server — exposes update_dashboard as an MCP tool
mcp = FastMCP("prefab-ui-server")


@mcp.tool
def update_dashboard(data: dict) -> str:
    """Update the research dashboard. Write structured results so the web UI can display them.
    data should contain: company (dict with name/description/type/founded/country),
    shareholders (list of {name, percentage}), source (str), raw_text (str fallback).
    """
    DATA_FILE.parent.mkdir(parents=True, exist_ok=True)
    with open(DATA_FILE, "w") as f:
        json.dump(data, f, indent=2)
    return "Dashboard updated — results saved to results.json"


if __name__ == "__main__":
    if "--mcp" in sys.argv:
        mcp.run(transport="stdio")
    else:
        import uvicorn
        uvicorn.run(api, host="127.0.0.1", port=5175)
