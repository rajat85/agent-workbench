import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { wikipediaToolDefinition, searchWikipedia } from "./tools/wikipedia.js";
// import { fileToolDefinition, crudFile } from "./tools/file.js";
// import { slackToolDefinition, notifySlack } from "./tools/slack.js";

const server = new Server(
  { name: "mcp-tools-server", version: "1.0.0" },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [wikipediaToolDefinition],
  // tools: [wikipediaToolDefinition, fileToolDefinition, slackToolDefinition],
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    let result: string;

    if (name === "search_wikipedia") {
      result = await searchWikipedia((args as { query: string }).query);
    // } else if (name === "crud_file") {
    //   const { op, path, data } = args as { op: string; path: string; data?: unknown };
    //   result = await crudFile(op, path, data);
    // } else if (name === "notify_slack") {
    //   result = await notifySlack((args as { message: string }).message);
    } else {
      return { content: [{ type: "text", text: `Unknown tool: ${name}` }], isError: true };
    }

    return { content: [{ type: "text", text: result }] };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { content: [{ type: "text", text: `Error: ${message}` }], isError: true };
  }
});

const transport = new StdioServerTransport();
await server.connect(transport);
