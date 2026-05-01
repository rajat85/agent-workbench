import { readFile, writeFile, utimes } from "fs/promises";
import { existsSync, mkdirSync } from "fs";
import path from "path";

const DATA_DIR = path.resolve(process.cwd(), "../data");

function safeDataPath(filePath: string): string {
  const resolved = path.resolve(DATA_DIR, filePath);
  const relative = path.relative(DATA_DIR, resolved);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error("Path traversal not allowed");
  }
  return resolved;
}

export const dashboardToolDefinition = {
  name: "update_dashboard",
  description:
    "Notify the Prefab dashboard that saved research data is ready. Optionally writes dashboard data before refreshing.",
  inputSchema: {
    type: "object" as const,
    properties: {
      path: {
        type: "string",
        description: "Relative JSON file path in the data directory. Defaults to results.json.",
      },
      data: {
        type: "object",
        description: "Optional dashboard data to write before refreshing.",
      },
    },
  },
};

export async function updateDashboard(filePath = "results.json", data?: unknown): Promise<string> {
  if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });
  const full = safeDataPath(filePath);

  if (data !== undefined) {
    await writeFile(full, JSON.stringify(data, null, 2), "utf8");
  } else if (!existsSync(full)) {
    throw new Error(`Dashboard data file not found: ${filePath}`);
  } else {
    const now = new Date();
    await utimes(full, now, now);
  }

  const content = JSON.parse(await readFile(full, "utf8")) as {
    latest?: { company?: { name?: string }; source?: string };
    company?: { name?: string };
    records?: unknown[];
    source?: string;
  };
  const latest = content.latest ?? content;

  return JSON.stringify({
    status: "dashboard_updated",
    path: filePath,
    company: latest.company?.name ?? null,
    source: latest.source ?? null,
    record_count: Array.isArray(content.records) ? content.records.length : null,
  });
}
