import type { McpCallRequest, McpInputAnswer } from "./mcp-hub-contract.ts";

export interface AdmittedCall {
  readonly request: McpCallRequest;
  readonly epoch: number;
  readonly answer?: McpInputAnswer | undefined;
}
