import { fakeMcpTools } from "../control/fake-mcp-server.ts";
import { toolCopyOf } from "../src/mcp/mcp-hub-results.ts";
import {
  fingerprintedMcpCopiesOf,
  mcpCallFingerprintOf,
} from "../src/mcp/mcp-tool-fingerprint.ts";

export const fakeToolFingerprintOf = async (toolName: string) => {
  const [copy] = await fingerprintedMcpCopiesOf(
    fakeMcpTools.filter(({ name }) => name === toolName).map(toolCopyOf)
  );
  if (copy === undefined) {
    throw new Error(`The fake MCP server has no tool ${toolName}`);
  }
  return mcpCallFingerprintOf(copy);
};

export const fakeSearchFingerprint = await fakeToolFingerprintOf("search");
