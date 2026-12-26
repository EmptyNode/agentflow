import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { toolSchemas, EXTERNAL_ACTION_TOOLS, getToolMetadata, executeLocal } from "./tools.js";

const server = new McpServer({
  name: "agentflow-preview-tools",
  version: "0.3.0",
});

// Expose safe local preview tools over MCP stdio. Real external actions (send_email, create_event)
// run only through the authenticated approval executor in the API process.
for (const [name, schema] of Object.entries(toolSchemas)) {
  if (EXTERNAL_ACTION_TOOLS.has(name)) continue;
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
