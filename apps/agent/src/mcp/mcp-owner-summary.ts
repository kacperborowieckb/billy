import { Clock, Effect, Option, Schema } from "effect";

import type { OwnerSummaryAccess } from "../approval/approval-summary.ts";
import type { McpApprovalRead } from "./mcp-approval-read.ts";
import { mcpApprovalSummaryOf } from "./mcp-approval-summary.ts";
import { mcpCatalogToolOf, mcpEntryOf } from "./mcp-catalog.ts";
import type { McpCatalogEntry } from "./mcp-catalog.ts";
import { mcpChangeSummaryOf, shownMcpChangesIn } from "./mcp-change-summary.ts";
import { failureReasonOf } from "./mcp-failure.ts";
import { readForOwner } from "./mcp-owner-read.ts";
import type { McpOwnerReading } from "./mcp-owner-read.ts";
import { mcpTitleSummaryOf, quotedTitleIn } from "./mcp-title-summary.ts";
import type { McpCallInput } from "./mcp-tool-services.ts";

const maxReadTitles = 20;
const concurrentReads = 5;

const decodeIds = Schema.decodeUnknownOption(
  Schema.NonEmptyArray(Schema.NonEmptyString)
);

const decodeText = Schema.decodeUnknownOption(Schema.NonEmptyString);

interface SummarizedCall<Read extends McpApprovalRead> {
  readonly entry: McpCatalogEntry;
  readonly input: McpCallInput;
  readonly read: Read;
  readonly readOf: (
    args: Readonly<Record<string, unknown>>
  ) => Effect.Effect<Option.Option<string>>;
}

const codeSummaryOf = ({
  entry,
  input,
}: Pick<SummarizedCall<McpApprovalRead>, "entry" | "input">) =>
  mcpApprovalSummaryOf(entry, input.tool, input.arguments ?? {});

const unreadSummaryOf = (
  call: Pick<SummarizedCall<McpApprovalRead>, "entry" | "input" | "read">
) =>
  call.read._tag === "Titles"
    ? `${codeSummaryOf(call)} (code could not read the title)`
    : mcpChangeSummaryOf({
        summary: codeSummaryOf(call),
        displayName: call.entry.displayName,
        note: call.read.note,
        shownChanges: Option.none(),
      });

const titleSummaryOf = Effect.fnUntraced(function* titleSummaryOf(
  call: SummarizedCall<Extract<McpApprovalRead, { _tag: "Titles" }>>
) {
  const { entry, input, read, readOf } = call;
  const ids = decodeIds(input.arguments?.[read.idsArgument]);
  if (Option.isNone(ids)) {
    return unreadSummaryOf(call);
  }
  const uniqueIds = [...new Set(ids.value)];
  const targets = yield* Effect.forEach(
    uniqueIds.slice(0, maxReadTitles),
    (id) =>
      readOf({ [read.readArgument]: id }).pipe(
        Effect.map((resultText) => ({
          id,
          quotedTitle: resultText.pipe(
            Option.flatMap((text) => quotedTitleIn(text, read.titleField))
          ),
        }))
      ),
    { concurrency: concurrentReads }
  );
  return mcpTitleSummaryOf({
    displayName: entry.displayName,
    read,
    targets,
    omittedCount: uniqueIds.length - targets.length,
  });
});

const changeReadArgumentsOf = (
  read: Extract<McpApprovalRead, { _tag: "Changes" }>,
  args: Readonly<Record<string, unknown>>
) =>
  Option.all(
    Object.entries(read.readArgumentOf).map(([argument, readArgument]) =>
      decodeText(args[argument]).pipe(
        Option.map((value) => [readArgument, value] as const)
      )
    )
  ).pipe(Option.map((pairs) => Object.fromEntries(pairs)));

const changeSummaryOf = Effect.fnUntraced(function* changeSummaryOf(
  call: SummarizedCall<Extract<McpApprovalRead, { _tag: "Changes" }>>
) {
  const { entry, input, read, readOf } = call;
  const readArguments = changeReadArgumentsOf(read, input.arguments ?? {});
  const resultText = Option.isSome(readArguments)
    ? yield* readOf(readArguments.value)
    : Option.none<string>();
  return mcpChangeSummaryOf({
    summary: codeSummaryOf(call),
    displayName: entry.displayName,
    note: read.note,
    shownChanges: resultText.pipe(Option.flatMap(shownMcpChangesIn)),
  });
});

export const mcpOwnerSummaryOf = Effect.fnUntraced(function* mcpOwnerSummaryOf(
  { services, eventId }: Pick<McpOwnerReading, "services" | "eventId">,
  input: McpCallInput,
  { mayReachDestinations }: OwnerSummaryAccess
) {
  const entry = mcpEntryOf(services.catalog, input.connection);
  const read =
    entry === undefined
      ? undefined
      : mcpCatalogToolOf(entry, input.tool)?.approvalRead;
  if (entry === undefined || read === undefined) {
    return Option.none<string>();
  }
  const reading: McpOwnerReading = {
    services,
    eventId,
    deadlineMillis:
      (yield* Clock.currentTimeMillis) +
      services.behavior.mcpApprovalReadTimeoutMillis,
  };
  const readOf = (args: Readonly<Record<string, unknown>>) =>
    mayReachDestinations
      ? readForOwner(reading, {
          connection: entry.catalogId,
          tool: read.readTool,
          arguments: args,
        })
      : Effect.succeed(Option.none<string>());
  const call = { entry, input, readOf };
  const summary =
    read._tag === "Titles"
      ? titleSummaryOf({ ...call, read })
      : changeSummaryOf({ ...call, read });
  return Option.some(
    yield* summary.pipe(
      Effect.catchDefect((defect) =>
        Effect.logWarning("The Owner Summary was not read", {
          reason: failureReasonOf(defect),
        }).pipe(Effect.as(unreadSummaryOf({ ...call, read })))
      )
    )
  );
});
