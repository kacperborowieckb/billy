import { Effect, Schema } from "effect";

import { FrozenReadSchema, runFrozenRead, unread } from "../mcp/frozen-read.ts";
import type {
  FrozenReadOutcome,
  FrozenReadServices,
} from "../mcp/frozen-read.ts";
import { mcpEntryOf } from "../mcp/mcp-catalog.ts";
import type { McpToolServices } from "../mcp/mcp-tool-services.ts";
import type { CheckFailureKind } from "./trigger-failure.ts";

const ServiceReadSchema = Schema.Struct({
  ...FrozenReadSchema.fields,
  signInId: Schema.optionalKey(Schema.String),
});

export type ServiceRead = typeof ServiceReadSchema.Type;

const PageWatchReadSchema = Schema.Struct({
  kind: Schema.Literal("page"),
  url: Schema.String,
});

export type PageWatchRead = typeof PageWatchReadSchema.Type;

export const TriggerReadSchema = Schema.Union([
  PageWatchReadSchema,
  ServiceReadSchema,
]);

export type TriggerRead = typeof TriggerReadSchema.Type;

export const isPageWatchRead = (read: TriggerRead): read is PageWatchRead =>
  "kind" in read;

export const serviceReadOf = (read: TriggerRead | undefined) =>
  read === undefined || isPageWatchRead(read) ? undefined : read;

const ReadJsonSchema = Schema.fromJsonString(TriggerReadSchema);

export const encodeTriggerRead = Schema.encodeSync(ReadJsonSchema);

export const decodeTriggerRead = Schema.decodeUnknownSync(ReadJsonSchema);

export type ServiceReadServices = FrozenReadServices &
  Pick<McpToolServices, "signIns">;

export type ServiceReadOutcome = FrozenReadOutcome<CheckFailureKind>;

export const isSignedInAsApproved = (
  { signIns }: Pick<McpToolServices, "signIns">,
  { connection, signInId }: ServiceRead
) => signIns.get(connection) === signInId;

const blockedBeforeReading = (
  services: ServiceReadServices,
  read: ServiceRead
): CheckFailureKind | undefined => {
  if (
    mcpEntryOf(services.catalog, read.connection)?.pollSeconds === undefined
  ) {
    return "not_a_source";
  }
  return services.states.get(read.connection) === "ready" &&
    !isSignedInAsApproved(services, read)
    ? "account_changed"
    : undefined;
};

export const runTriggerRead = (
  services: ServiceReadServices,
  read: ServiceRead
): Effect.Effect<ServiceReadOutcome> => {
  const blocked = blockedBeforeReading(services, read);
  return blocked === undefined
    ? runFrozenRead(services, read)
    : Effect.succeed(unread(blocked));
};
