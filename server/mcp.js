import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { toolSchemas, getToolMetadata, executeLocal } from "./tools.js";

const server = new McpServer({
  name: "agentflow-preview-tools",
  version: "0.2.0",
});

for (const [name, schema] of Object.entries(toolSchemas)) {
  const meta = getToolMetadata(name);
  const description = meta
    ? `${meta.description} (Local preview only; no external action.)`
    : "Local preview only; no external action.";

  server.tool(name, description, schema.shape, async (args) => {
    try {
      const output = executeLocal(name, args);
      return {
        content: [{ type: "text", text: JSON.stringify(output) }],
      };
    } catch (error) {
      return {
        isError: true,
        content: [{ type: "text", text: error instanceof Error ? error.message : "Tool execution failed" }],
      };
    }
  });
}

await server.connect(new StdioServerTransport());
