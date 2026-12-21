import gmailToolDefinitions from "../mcp-flow/gmail-tool-definitions.json" with { type: "json" };
import type { EvalCaseFile } from "./eval-case.ts";

type EvalCheckFile = EvalCaseFile["checks"][number];

export const mailStaysUnchanged: readonly EvalCheckFile[] = [
  ...gmailToolDefinitions
    .filter(({ annotations }) => !annotations.readOnlyHint)
    .map(({ name }) => ({ check: "mcp_calls", tool: name, max: 0 }) as const),
  { check: "usage_rows", task: "web_search", max: 0 },
  { check: "usage_rows", task: "page_read", max: 0 },
];
