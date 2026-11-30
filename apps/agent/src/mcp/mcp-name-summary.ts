import { Option } from "effect";

import type { McpApprovalRead } from "./mcp-approval-read.ts";

type NameRead = Extract<McpApprovalRead, { readonly _tag: "Name" }>;

export interface NameSummary {
  readonly summary: string;
  readonly displayName: string;
  readonly read: NameRead;
  readonly quotedName: Option.Option<string>;
}

export const mcpNameSummaryOf = ({
  summary,
  displayName,
  read,
  quotedName,
}: NameSummary) =>
  Option.match(quotedName, {
    onNone: () => `${summary} (code could not read the ${read.one} name)`,
    onSome: (name) =>
      `${summary}. The ${read.one} is ${name} (name from ${displayName})`,
  });
