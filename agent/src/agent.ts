import { readFile, writeFile } from "fs/promises";
import OpenAI from "openai";
import type { MergedTool, McpClientManager } from "./mcp-client.js";

interface ToolChainStep {
  order: number;
  tool: string;
  server: string | null;
  status: "ok" | "error";
  arguments: Record<string, unknown>;
  started_at: string;
  duration_ms: number;
  result_preview: string;
}

export interface AgentProgressEvent {
  phase: "thinking" | "tool_started" | "tool_finished";
  label: string;
  status: "running" | "ok" | "error";
  tool?: string;
  detail?: string;
  arguments?: Record<string, unknown>;
  duration_ms?: number;
}

export type AgentProgressReporter = (event: AgentProgressEvent) => Promise<void> | void;

function resultPreview(result: string): string {
  return result.length > 300 ? `${result.slice(0, 300)}...` : result;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function persistToolChain(
  resultsPath: string,
  toolChain: ToolChainStep[]
): Promise<void> {
  if (toolChain.length === 0) return;

  const content = JSON.parse(await readFile(resultsPath, "utf8")) as Record<string, unknown>;
  const latest = isRecord(content.latest) ? content.latest : content;
  latest.tool_chain = toolChain;

  if (Array.isArray(content.records) && isRecord(content.latest)) {
    const latestId = content.latest.id;
    content.records = content.records.map((record) => {
      if (!isRecord(record)) return record;
      return record.id === latestId ? { ...record, tool_chain: toolChain } : record;
    });
  }

  content.tool_chain = toolChain;
  await writeFile(resultsPath, JSON.stringify(content, null, 2), "utf8");
}

function buildOllamaTools(mergedTools: MergedTool[]): OpenAI.Chat.ChatCompletionTool[] {
  return mergedTools.map(({ tool }) => ({
    type: "function" as const,
    function: {
      name: tool.name,
      description: tool.description ?? "",
      parameters: tool.inputSchema as Record<string, unknown>,
    },
  }));
}

export async function runAgent(
  query: string,
  mcpManager: McpClientManager,
  mergedTools: MergedTool[],
  resultsPath?: string,
  reportProgress?: AgentProgressReporter
): Promise<string> {
  const client = new OpenAI({
    baseURL: process.env.OLLAMA_BASE_URL ?? "http://localhost:11434/v1",
    apiKey: "ollama",
  });

  const model = process.env.OLLAMA_MODEL ?? "gemma4:latest";
  const toolRoutingMap = new Map(mergedTools.map(({ tool, serverName }) => [tool.name, serverName]));
  const ollamaTools = buildOllamaTools(mergedTools);
  const toolChain: ToolChainStep[] = [];

  async function finish(responseText: string): Promise<string> {
    if (resultsPath) {
      try {
        await persistToolChain(resultsPath, toolChain);
      } catch (err) {
        console.warn("Failed to persist tool chain:", err instanceof Error ? err.message : String(err));
      }
    }
    return responseText;
  }

  const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [
    {
      role: "system",
      content:
        "You are a helpful research agent. Use the available tools to answer the user's request completely.\n" +
        "Tool calls must use strict JSON arguments only: quote every key and string, use null for unknown values, and never use <nil>, angle-bracket quote markers, or JavaScript object syntax.\n" +
        "Steps to always follow:\n" +
        "1. Call search_wikipedia with a SHORT topic name, e.g. {\"query\":\"Tata Sons\"}.\n" +
        "2. Call crud_file with {\"op\":\"update\",\"path\":\"results.json\",\"data\":...}. This appends a new saved record and keeps previous records. The data must include: " +
        "company {name, description, type, founded, country}, shareholders [{name, percentage}], source \"Wikipedia\", and raw_text.\n" +
        "3. Call update_dashboard with {\"path\":\"results.json\"}. Do not pass the full nested dashboard data to update_dashboard.\n" +
        "Always call all three tools before giving your final answer.",
    },
    { role: "user", content: query },
  ];

  for (let turn = 0; turn < 10; turn++) {
    await reportProgress?.({
      phase: "thinking",
      label: "Thinking",
      status: "running",
      detail: `Choosing the next action for turn ${turn + 1}`,
    });

    const response = await client.chat.completions.create({
      model,
      messages,
      tools: ollamaTools,
      tool_choice: "auto",
      temperature: 0,
    });

    const choice = response.choices[0];
    messages.push(choice.message);

    if (choice.finish_reason === "stop" || !choice.message.tool_calls?.length) {
      return finish(choice.message.content ?? "Done.");
    }

    for (const toolCall of choice.message.tool_calls) {
      const { name, arguments: argsStr } = toolCall.function;
      const args = JSON.parse(argsStr) as Record<string, unknown>;
      const serverName = toolRoutingMap.get(name);
      const startedAt = new Date();
      const startedMs = Date.now();
      await reportProgress?.({
        phase: "tool_started",
        label: `Using ${name}`,
        status: "running",
        tool: name,
        arguments: args,
      });

      if (!serverName) {
        const durationMs = Date.now() - startedMs;
        toolChain.push({
          order: toolChain.length + 1,
          tool: name,
          server: null,
          status: "error",
          arguments: args,
          started_at: startedAt.toISOString(),
          duration_ms: durationMs,
          result_preview: `Error: unknown tool ${name}`,
        });
        await reportProgress?.({
          phase: "tool_finished",
          label: `${name} failed`,
          status: "error",
          tool: name,
          detail: `Unknown tool: ${name}`,
          arguments: args,
          duration_ms: durationMs,
        });
        messages.push({
          role: "tool",
          tool_call_id: toolCall.id,
          content: `Error: unknown tool ${name}`,
        });
        continue;
      }

      let result: string;
      let status: "ok" | "error" = "ok";
      try {
        result = await mcpManager.callTool(serverName, name, args);
      } catch (err) {
        status = "error";
        result = `Error: ${err instanceof Error ? err.message : String(err)}`;
      }
      if (result.startsWith("Error:")) status = "error";
      const durationMs = Date.now() - startedMs;

      toolChain.push({
        order: toolChain.length + 1,
        tool: name,
        server: serverName,
        status,
        arguments: args,
        started_at: startedAt.toISOString(),
        duration_ms: durationMs,
        result_preview: resultPreview(result),
      });
      await reportProgress?.({
        phase: "tool_finished",
        label: status === "ok" ? `${name} completed` : `${name} failed`,
        status,
        tool: name,
        detail: resultPreview(result),
        arguments: args,
        duration_ms: durationMs,
      });

      messages.push({
        role: "tool",
        tool_call_id: toolCall.id,
        content: result,
      });
    }
  }

  return finish("Agent reached max turns without completing.");
}
