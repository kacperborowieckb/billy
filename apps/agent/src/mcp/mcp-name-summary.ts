import type { McpApprovalRead } from "./mcp-approval-read.ts";

type NameRead = Extract<McpApprovalRead, { readonly _tag: "Name" }>;

export interface ReadTarget {
  readonly name: string;
  readonly when: string | undefined;
}

export const shownTargetOf = ({ name, when }: ReadTarget) =>
  when === undefined ? name : `${name}, ${when}`;

export interface NameSummary {
  readonly summary: string;
  readonly displayName: string;
  readonly read: NameRead;
  readonly target: ReadTarget | undefined;
}

export const mcpNameSummaryOf = ({
  summary,
  displayName,
  read,
  target,
}: NameSummary) =>
  target === undefined
    ? `${summary} (code could not read the ${read.one} name)`
    : `${summary} (${target.when === undefined ? "name" : "name and time"} from ${displayName})`;
