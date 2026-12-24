import { Effect, Option, Schema } from "effect";

import type { OwnerSummaryAccess } from "../approval/approval-summary.ts";
import { freezeMcpRead } from "../mcp/freeze-mcp-read.ts";
import { chosenMcpCallOf } from "../mcp/mcp-call-connection.ts";
import { isBoundedMcpCall } from "../mcp/mcp-tool-services.ts";
import type { McpToolServices } from "../mcp/mcp-tool-services.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { PageUrl } from "../page-read/page-url.ts";
import { encodeTriggerRead, isPageWatchRead } from "./trigger-read.ts";
import type {
  PageWatchRead,
  ServiceRead,
  TriggerRead,
} from "./trigger-read.ts";
import { maxTriggerReadArgumentCharacters } from "./trigger-values.ts";

export const notAReadMessage =
  "A watch can only use a tool that reads. This call changes something, so nothing is watched with it.";

export const notAWatchedServiceMessage = (service: string) =>
  `Billy cannot watch ${service} yet, so nothing is watched with it. Tell the Owner.`;

export const readTooLongMessage =
  "The arguments of the read are too long to show on the card. Use shorter arguments.";

export interface ReadInput {
  readonly connection?: string | undefined;
  readonly tool: string;
  readonly arguments?: Readonly<Record<string, unknown>> | undefined;
}

const failed = (message: string) => Effect.fail(new ToolFailed({ message }));

export const frozenReadOf = Effect.fnUntraced(function* frozenReadOf(
  mcp: McpToolServices,
  eventId: string,
  input: ReadInput
) {
  const chosen = yield* Effect.fromResult(chosenMcpCallOf(mcp, input)).pipe(
    Effect.mapError((message) => new ToolFailed({ message }))
  );
  const { entry, read } = yield* freezeMcpRead(mcp, {
    call: chosen,
    eventId,
    notAReadMessage,
  });
  if (entry.pollSeconds === undefined) {
    return yield* failed(notAWatchedServiceMessage(entry.displayName));
  }
  if (
    JSON.stringify(read.arguments).length > maxTriggerReadArgumentCharacters
  ) {
    return yield* failed(readTooLongMessage);
  }
  const signInId = mcp.signIns.get(chosen.connection);
  return {
    ...read,
    ...(signInId === undefined ? {} : { signInId }),
  } satisfies ServiceRead;
});

export const invalidPageUrlMessage =
  "The page URL must be one http or https URL with no user name or password, as the Owner wrote it or as a search_web or read_page result gave it.";

const decodePageUrl = Schema.decodeUnknownOption(PageUrl);

export const frozenPageReadOf = (url: string) =>
  Option.match(decodePageUrl(url), {
    onNone: () => failed(invalidPageUrlMessage),
    onSome: (valid) =>
      Effect.succeed({ kind: "page", url: valid } satisfies PageWatchRead),
  });

export const isSameRead = (
  read: TriggerRead | undefined,
  other: TriggerRead | undefined
) =>
  read === undefined || other === undefined
    ? read === other
    : encodeTriggerRead(read) === encodeTriggerRead(other);

interface ReadToSend {
  readonly read: TriggerRead;
  readonly approved: TriggerRead | undefined;
  readonly access: OwnerSummaryAccess;
}

export const mayReadNow = (
  mcp: McpToolServices,
  { read, approved, access }: ReadToSend
) => {
  if (isSameRead(read, approved)) {
    return true;
  }
  if (isPageWatchRead(read)) {
    return access.trustLevel === "owner" || access.isFoundUrl(read.url);
  }
  return (
    access.mayReachDestinations ||
    isBoundedMcpCall(mcp, {
      connection: read.connection,
      tool: read.tool,
      arguments: read.arguments,
    })
  );
};
