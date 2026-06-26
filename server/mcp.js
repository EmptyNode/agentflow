import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { toolSchemas, executeLocal } from "./tools.js";
const server = new McpServer({ name:"agentflow-preview-tools", version:"0.1.0" });
for (const [name, schema] of Object.entries(toolSchemas)) {
  server.tool(name, "Local preview only; no external action", schema.shape, async args => ({
    content:[{type:"text",text:JSON.stringify(executeLocal(name,args))}]
  }));
}
await server.connect(new StdioServerTransport());
