import OpenAI from "openai";
import type { MergedTool, McpClientManager } from "./mcp-client.js";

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
  mergedTools: MergedTool[]
): Promise<string> {
  const client = new OpenAI({
    baseURL: process.env.OLLAMA_BASE_URL ?? "http://localhost:11434/v1",
    apiKey: "ollama",
  });

  const model = process.env.OLLAMA_MODEL ?? "gemma4:latest";
  const toolRoutingMap = new Map(mergedTools.map(({ tool, serverName }) => [tool.name, serverName]));
  const ollamaTools = buildOllamaTools(mergedTools);

  const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [
    {
      role: "system",
      content:
        "You are a helpful research agent. Use the available tools to answer the user's request completely.\n" +
        "Steps to always follow:\n" +
        "1. Call search_wikipedia with a SHORT topic name (e.g. 'Tata Sons', not 'ownership of Tata Sons').\n" +
        "2. Call crud_file with op=create, path=results.json, and structured data including: " +
        "company (name, description, type, founded, country), shareholders (list of {name, percentage}), source='Wikipedia', raw_text (full extract).\n" +
        "3. Call update_dashboard with the same structured data object so the dashboard refreshes.\n" +
        "Always call all three tools before giving your final answer.",
    },
    { role: "user", content: query },
  ];

  for (let turn = 0; turn < 10; turn++) {
    const response = await client.chat.completions.create({
      model,
      messages,
      tools: ollamaTools,
      tool_choice: "auto",
    });

    const choice = response.choices[0];
    messages.push(choice.message);

    if (choice.finish_reason === "stop" || !choice.message.tool_calls?.length) {
      return choice.message.content ?? "Done.";
    }

    for (const toolCall of choice.message.tool_calls) {
      const { name, arguments: argsStr } = toolCall.function;
      const args = JSON.parse(argsStr) as Record<string, unknown>;
      const serverName = toolRoutingMap.get(name);

      if (!serverName) {
        messages.push({
          role: "tool",
          tool_call_id: toolCall.id,
          content: `Error: unknown tool ${name}`,
        });
        continue;
      }

      let result: string;
      try {
        result = await mcpManager.callTool(serverName, name, args);
      } catch (err) {
        result = `Error: ${err instanceof Error ? err.message : String(err)}`;
      }

      messages.push({
        role: "tool",
        tool_call_id: toolCall.id,
        content: result,
      });
    }
  }

  return "Agent reached max turns without completing.";
}
