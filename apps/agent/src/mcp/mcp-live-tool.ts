import type { McpToolCopy } from "./mcp-tool-copy.ts";
import {
  fingerprintedMcpCopiesOf,
  mcpCallFingerprintOf,
} from "./mcp-tool-fingerprint.ts";

export interface ExpectedMcpTool {
  readonly tool: string;
  readonly expectedFingerprint: string;
}

export const listsExpectedMcpTool = async (
  liveTools: readonly McpToolCopy[],
  { tool, expectedFingerprint }: ExpectedMcpTool
) => {
  const named = liveTools.filter(({ name }) => name === tool);
  const fingerprinted = await Promise.all(
    named.map((copy) => fingerprintedMcpCopiesOf([copy]))
  );
  return (
    named.length > 0 &&
    fingerprinted
      .flat()
      .every((copy) => mcpCallFingerprintOf(copy) === expectedFingerprint)
  );
};
