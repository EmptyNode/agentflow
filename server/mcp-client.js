import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fileURLToPath } from "node:url";

const MCP_SERVER_PATH = fileURLToPath(new URL("./mcp.js", import.meta.url));

function withTimeout(promise, timeoutMs, label) {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    if (typeof timer.unref === "function") timer.unref();
  });
  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
}

export async function callPreviewTool(name, args, options = {}) {
  const timeoutMs = Number(options.timeoutMs ?? 10000);
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [MCP_SERVER_PATH],
    stderr: "pipe",
  });

  let stderrBuf = "";
  if (transport.stderr) {
    transport.stderr.on("data", (chunk) => {
      if (stderrBuf.length < 2048) stderrBuf += String(chunk);
    });
  }

  const client = new Client({ name: "agentflow", version: "0.2.0" });
  try {
    const result = await withTimeout(
      (async () => {
        await client.connect(transport);
        return client.callTool({ name, arguments: args });
      })(),
      timeoutMs,
      `MCP tool "${name}"`
    );

    if (result.isError) {
      const msg = result.content?.[0]?.text || "Preview tool failed";
      throw new Error(msg);
    }

    // Parse JSON payload when the tool returned a single text block for cleaner UI rendering
    const textBlock = result.content?.find((item) => item.type === "text");
    if (textBlock?.text) {
      try {
        return JSON.parse(textBlock.text);
      } catch {
        return result.content;
      }
    }
    return result.content;
  } catch (error) {
    const detail = stderrBuf.trim() ? ` (${stderrBuf.trim().slice(0, 200)})` : "";
    throw new Error(`${error instanceof Error ? error.message : "MCP preview call failed"}${detail}`);
  } finally {
    try {
      await client.close();
    } catch {
      // Ignore close errors after timeout or transport failure
    }
  }
}
