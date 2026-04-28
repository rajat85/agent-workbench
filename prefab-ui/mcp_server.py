import json
from pathlib import Path

from fastmcp import FastMCP

DATA_FILE = Path(__file__).parent.parent / "data" / "results.json"

mcp = FastMCP("prefab-ui-server")


@mcp.tool
def update_dashboard(data: dict) -> str:
    """Write research results to results.json so the Prefab dashboard displays them on next refresh."""
    DATA_FILE.parent.mkdir(parents=True, exist_ok=True)
    with open(DATA_FILE, "w") as f:
        json.dump(data, f, indent=2)
    return "Dashboard updated — refresh http://127.0.0.1:5175 to see results"


if __name__ == "__main__":
    mcp.run(transport="stdio")
