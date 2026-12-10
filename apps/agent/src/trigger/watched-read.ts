import { Effect, Option, Schema } from "effect";

import type { OwnerSummaryAccess } from "../approval/approval-summary.ts";
import { chosenMcpCallOf } from "../mcp/mcp-call-connection.ts";
import { mcpCatalogToolOf, mcpEntryOf } from "../mcp/mcp-catalog.ts";
import { argumentsWithOwnerConfirmation } from "../mcp/mcp-owner-confirmation.ts";
import {
  callRefusalOf,
  expectedMcpFingerprintOf,
  isBoundedMcpCall,
  mcpCallKind,
  mcpCopyOf,
} from "../mcp/mcp-tool-services.ts";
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
  const refusal = callRefusalOf(mcp, chosen);
  if (refusal !== undefined) {
    if (mcp.states.get(chosen.connection) === "needs_sign_in") {
      yield* mcp.requestConnect(eventId, chosen.connection).pipe(Effect.orDie);
    }
    return yield* failed(refusal);
  }
  if (mcpCallKind(mcp, chosen) !== "read") {
    return yield* failed(notAReadMessage);
  }
  const entry = mcpEntryOf(mcp.catalog, chosen.connection);
  const expectedFingerprint = expectedMcpFingerprintOf(mcp, chosen);
  if (entry?.pollSeconds === undefined || expectedFingerprint === undefined) {
    return yield* failed(
      notAWatchedServiceMessage(entry?.displayName ?? chosen.connection)
    );
  }
  const sentArguments = argumentsWithOwnerConfirmation({
    confirmationArgument: mcpCatalogToolOf(entry, chosen.tool)
      ?.confirmationArgument,
    inputSchema: mcpCopyOf(mcp.copies, chosen.connection, chosen.tool)
      ?.inputSchema,
    args: chosen.arguments ?? {},
    approvedByOwner: false,
  }) as ServiceRead["arguments"];
  if (JSON.stringify(sentArguments).length > maxTriggerReadArgumentCharacters) {
    return yield* failed(readTooLongMessage);
  }
  const signInId = mcp.signIns.get(chosen.connection);
  return {
    connection: chosen.connection,
    tool: chosen.tool,
    arguments: sentArguments,
    expectedFingerprint,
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
