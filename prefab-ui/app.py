import json
import sys
from pathlib import Path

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


def load_data() -> dict:
    if DATA_FILE.exists():
        with open(DATA_FILE) as f:
            return json.load(f)
    return {}


def build_app() -> PrefabApp:
    data = load_data()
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
                    SetState("result_text", ""),
                    Fetch.post(
                        "http://localhost:3000/query",
                        body={"query": "{{ query }}"},
                        on_success=[
                            SetState("status", "Done ✓"),
                            SetState("result_text", "{{ $result.result }}"),
                        ],
                        on_error=SetState("status", "Error — check agent terminal"),
                    ),
                ],
            )

        Badge("{{ status }}", variant="secondary")

        # Live agent response text
        Text("{{ result_text }}", css_class="text-sm text-gray-600 whitespace-pre-wrap")

        # Static data loaded from results.json at page load
        if company:
            with Card(css_class="p-4 mt-4"):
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
            with Card(css_class="p-4 mt-4"):
                Heading("Research Result", level=2)
                Text(raw_text)

        if data.get("source"):
            Text(f"Source: {data['source']}", css_class="text-xs text-gray-400 mt-4")

    return PrefabApp(
        title="Research Dashboard",
        view=view,
        state={
            "query": "",
            "status": "Data loaded — refresh after agent runs" if (company or raw_text) else "Enter a query above to start",
            "result_text": "",
        },
    )


# This is what `prefab serve app.py` picks up
app = build_app()


# FastMCP server — spawned by agent with --mcp flag
mcp = FastMCP("prefab-ui-server")


@mcp.tool
def update_dashboard(data: dict) -> str:
    """Write research results to results.json so the dashboard displays them on next page load."""
    DATA_FILE.parent.mkdir(parents=True, exist_ok=True)
    with open(DATA_FILE, "w") as f:
        json.dump(data, f, indent=2)
    return "Dashboard updated — refresh http://127.0.0.1:5175 to see results"


if __name__ == "__main__":
    if "--mcp" in sys.argv:
        mcp.run(transport="stdio")
    else:
        # Fallback: run prefab serve programmatically
        import subprocess
        subprocess.run(["prefab", "serve", __file__, "--reload"])
