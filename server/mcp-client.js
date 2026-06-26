import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fileURLToPath } from "node:url";
export async function callPreviewTool(name,args) {
  const transport = new StdioClientTransport({
    command:process.execPath,args:[fileURLToPath(new URL("./mcp.js",import.meta.url))]
  });
  const client = new Client({name:"agentflow",version:"0.1.0"});
  try {
    await client.connect(transport);
    const result = await client.callTool({name,arguments:args});
    if (result.isError) throw new Error("Preview tool failed");
    return result.content;
  } finally { await client.close(); }
}
