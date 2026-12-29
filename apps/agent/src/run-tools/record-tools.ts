import { runScriptToolName } from "../code-mode/script-api.ts";
import { runScriptToolOf } from "../personal-agent/run-script-tool-of.ts";
import type { ToolDeclaration } from "./tool-declaration.ts";

export const scriptTools: readonly ToolDeclaration[] = [
  {
    name: runScriptToolName,
    facts: { reads: ["record queries"], changes: [] },
    make: ({ eventId, services }) => runScriptToolOf(eventId, services),
  },
];
