import type { ModelMessage } from "ai";
import { Option, Schema } from "effect";

import { McpCallOutputSchema } from "../mcp/mcp-call-output.ts";
import type { McpCatalogEntry } from "../mcp/mcp-catalog.ts";
import { callMcpToolToolName } from "../mcp/mcp-tool-names.ts";
import { succeededCallsOf } from "../personal-agent/write-back.ts";
import type { SucceededCall } from "../personal-agent/write-back.ts";
import { firstLookUnreadText } from "./first-look-text.ts";

export type LookedAtService = Pick<
  McpCatalogEntry,
  "catalogId" | "displayName"
>;

const decodeMcpCallOutput = Schema.decodeUnknownOption(McpCallOutputSchema);

const readServiceOf = ({ call, output }: SucceededCall) =>
  call.toolName === callMcpToolToolName && output.type === "json"
    ? Option.toArray(decodeMcpCallOutput(output.value)).flatMap(
        ({ connection, status }) => (status === "done" ? [connection] : [])
      )
    : [];

export const withUnreadServicesTold =
  (services: readonly LookedAtService[]) =>
  (text: string, steps: readonly ModelMessage[]) => {
    const read = new Set(succeededCallsOf(steps).flatMap(readServiceOf));
    const unread = services.filter(({ displayName }) => !read.has(displayName));
    if (unread.length === 0) {
      return text;
    }
    const unreadText = firstLookUnreadText(
      unread.map(({ displayName }) => displayName)
    );
    return unread.length === services.length
      ? unreadText
      : `${text}\n\n${unreadText}`;
  };
