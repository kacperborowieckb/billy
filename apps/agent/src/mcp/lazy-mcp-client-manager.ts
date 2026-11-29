import { MCPClientManager } from "agents/mcp/client";

export class LazyMcpClientManager extends MCPClientManager {
  // oxlint-disable-next-line class-methods-use-this
  override restoreConnectionsFromStorage(): Promise<void> {
    return Promise.resolve();
  }

  speaksModernEra(serverId: string) {
    return this.mcpConnections[serverId]?.client.getProtocolEra() === "modern";
  }

  async relistTools(serverId: string, timeoutMillis: number) {
    const connection = this.mcpConnections[serverId];
    if (connection === undefined) {
      throw new Error("The MCP server is not connected");
    }
    const { tools } = await connection.client.listTools(undefined, {
      cacheMode: "refresh",
      timeout: timeoutMillis,
    });
    connection.tools = tools;
    return tools;
  }
}
