import { readFile, writeFile, unlink } from "fs/promises";
import { existsSync, mkdirSync } from "fs";
import { randomUUID } from "crypto";
import path from "path";

const DATA_DIR = path.resolve(process.cwd(), "../data");
const HISTORY_FILE = "results.json";

type JsonRecord = Record<string, unknown>;

function safePath(filePath: string): string {
  const resolved = path.resolve(DATA_DIR, filePath);
  const relative = path.relative(DATA_DIR, resolved);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error("Path traversal not allowed");
  }
  return resolved;
}

function isObject(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function looksLikeResult(value: unknown): value is JsonRecord {
  return isObject(value) && (
    isObject(value.company) ||
    Array.isArray(value.shareholders) ||
    typeof value.raw_text === "string" ||
    typeof value.source === "string"
  );
}

function withRecordMetadata(data: unknown): JsonRecord {
  const base = isObject(data) ? data : { value: data };
  return {
    ...base,
    id: randomUUID(),
    timestamp: new Date().toISOString(),
  };
}

function appendResult(existing: unknown, data: unknown): JsonRecord {
  const existingRecords = isObject(existing) && Array.isArray(existing.records)
    ? existing.records.filter(isObject)
    : [];

  const seedRecords = existingRecords.length === 0 && looksLikeResult(existing)
    ? [withRecordMetadata(existing)]
    : existingRecords;

  const latest = withRecordMetadata(data);
  const records = [...seedRecords, latest];

  return {
    ...latest,
    latest,
    records,
    updated_at: latest.timestamp,
    record_count: records.length,
  };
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
        description: "JSON data to write. Updating results.json appends this as a new history record.",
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
    mkdirSync(path.dirname(full), { recursive: true });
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
    const next = path.basename(filePath) === HISTORY_FILE
      ? appendResult(existing, data ?? {})
      : { ...existing, ...(data as object) };
    mkdirSync(path.dirname(full), { recursive: true });
    await writeFile(full, JSON.stringify(next, null, 2), "utf8");
    return path.basename(filePath) === HISTORY_FILE
      ? `Appended record to: ${filePath}`
      : `Updated: ${filePath}`;
  }

  if (op === "delete") {
    if (!existsSync(full)) throw new Error(`File not found: ${filePath}`);
    await unlink(full);
    return `Deleted: ${filePath}`;
  }

  throw new Error(`Unknown op: ${op}`);
}
