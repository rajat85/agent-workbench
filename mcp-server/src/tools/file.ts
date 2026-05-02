import { readFile, writeFile, unlink } from "fs/promises";
import { existsSync, mkdirSync } from "fs";
import path from "path";

const DATA_DIR = path.resolve(process.cwd(), "../data");

function safePath(filePath: string): string {
  const resolved = path.resolve(DATA_DIR, filePath);
  if (!resolved.startsWith(DATA_DIR)) {
    throw new Error("Path traversal not allowed");
  }
  return resolved;
}

export const fileToolDefinition = {
  name: "crud_file",
  description: "Create, read, update, or delete a JSON file in the data directory.",
  inputSchema: {
    type: "object" as const,
    properties: {
      op: {
        type: "string",
        enum: ["create", "read", "update", "delete"],
        description: "Operation to perform",
      },
      path: {
        type: "string",
        description: "Relative file path within data directory, e.g. 'results.json'",
      },
      data: {
        type: "object",
        description: "JSON data to write (required for create/update)",
      },
    },
    required: ["op", "path"],
  },
};

export async function crudFile(op: string, filePath: string, data?: unknown): Promise<string> {
  if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });
  const full = safePath(filePath);

  if (op === "create") {
    if (existsSync(full)) throw new Error(`File already exists: ${filePath}`);
    await writeFile(full, JSON.stringify(data ?? {}, null, 2), "utf8");
    return `Created: ${filePath}`;
  }

  if (op === "read") {
    if (!existsSync(full)) throw new Error(`File not found: ${filePath}`);
    const content = await readFile(full, "utf8");
    return content;
  }

  if (op === "update") {
    const existing = existsSync(full)
      ? JSON.parse(await readFile(full, "utf8"))
      : {};
    const merged = { ...existing, ...(data as object) };
    await writeFile(full, JSON.stringify(merged, null, 2), "utf8");
    return `Updated: ${filePath}`;
  }

  if (op === "delete") {
    if (!existsSync(full)) throw new Error(`File not found: ${filePath}`);
    await unlink(full);
    return `Deleted: ${filePath}`;
  }

  throw new Error(`Unknown op: ${op}`);
}
