import { Clock, Effect, Option, Schema } from "effect";
import type { DateTime } from "effect";

import type { OwnerSummaryAccess } from "../approval/approval-summary.ts";
import type { McpApprovalRead } from "./mcp-approval-read.ts";
import { mcpShownLineOf } from "./mcp-approval-summary.ts";
import { mcpCatalogToolOf, mcpEntryOf } from "./mcp-catalog.ts";
import type { McpCatalogEntry } from "./mcp-catalog.ts";
import { mcpChangeSummaryOf, shownMcpChangesIn } from "./mcp-change-summary.ts";
import { failureReasonOf } from "./mcp-failure.ts";
import { firstObjectIn, quotedFieldIn, shownFieldIn } from "./mcp-line-text.ts";
import { mcpNameSummaryOf, shownTargetOf } from "./mcp-name-summary.ts";
import type { ReadTarget } from "./mcp-name-summary.ts";
import { readForOwner } from "./mcp-owner-read.ts";
import type { McpOwnerReading } from "./mcp-owner-read.ts";
import { mcpTitleSummaryOf } from "./mcp-title-summary.ts";
import type { McpCallInput } from "./mcp-tool-services.ts";
import { shownWhenIn } from "./mcp-when-text.ts";

const maxShownNameCharacters = 60;
const maxShownNameWithoutTimeCharacters = 40;
const shownTargetCharacterBudget = 55;
const maxReadTitles = 20;
const concurrentReads = 5;

const decodeIds = Schema.decodeUnknownOption(
  Schema.NonEmptyArray(Schema.NonEmptyString)
);

const decodeText = Schema.decodeUnknownOption(Schema.NonEmptyString);

interface SummarizedCall<Read extends McpApprovalRead> {
  readonly entry: McpCatalogEntry;
  readonly ownerZone: Option.Option<DateTime.TimeZone>;
  readonly input: McpCallInput;
  readonly read: Read;
  readonly readOf: (
    args: Readonly<Record<string, unknown>>
  ) => Effect.Effect<Option.Option<string>>;
}

const codeSummaryOf = ({
  entry,
  input,
  ownerZone,
}: Pick<SummarizedCall<McpApprovalRead>, "entry" | "input" | "ownerZone">) =>
  mcpShownLineOf({
    entry,
    toolName: input.tool,
    args: input.arguments ?? {},
    ownerZone,
  });

const unreadSummaryOf = (
  call: Pick<
    SummarizedCall<McpApprovalRead>,
    "entry" | "input" | "ownerZone" | "read"
  >
) => {
  const { entry, read } = call;
  const summary = codeSummaryOf(call);
  switch (read._tag) {
    case "Titles": {
      return `${summary} (code could not read the title)`;
    }
    case "Changes": {
      return mcpChangeSummaryOf({
        summary,
        displayName: entry.displayName,
        note: read.note,
        shownChanges: Option.none(),
      });
    }
    case "Name": {
      return mcpNameSummaryOf({
        summary,
        displayName: entry.displayName,
        read,
        target: undefined,
      });
    }
    default: {
      return read satisfies never;
    }
  }
};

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
            Option.flatMap((text) =>
              quotedFieldIn(text, read.titleField, maxShownNameCharacters)
            )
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

const requiredReadArgumentsOf = (
  readArgumentOf: Readonly<Record<string, string>>,
  args: Readonly<Record<string, unknown>>
) =>
  Option.all(
    Object.entries(readArgumentOf).map(([argument, readArgument]) =>
      decodeText(args[argument]).pipe(
        Option.map((value) => [readArgument, value] as const)
      )
    )
  ).pipe(Option.map((pairs) => Object.fromEntries(pairs)));

const givenReadArgumentsOf = (
  readArgumentOf: Readonly<Record<string, string>>,
  args: Readonly<Record<string, unknown>>
) =>
  Object.fromEntries(
    Object.entries(readArgumentOf).flatMap(([argument, readArgument]) =>
      args[argument] === undefined ? [] : [[readArgument, args[argument]]]
    )
  );

const changeSummaryOf = Effect.fnUntraced(function* changeSummaryOf(
  call: SummarizedCall<Extract<McpApprovalRead, { _tag: "Changes" }>>
) {
  const { entry, input, read, readOf } = call;
  const readArguments = requiredReadArgumentsOf(
    read.readArgumentOf,
    input.arguments ?? {}
  );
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

const nameSummaryOf = Effect.fnUntraced(function* nameSummaryOf(
  call: SummarizedCall<Extract<McpApprovalRead, { _tag: "Name" }>>
) {
  const { entry, input, read, readOf } = call;
  const args = input.arguments ?? {};
  const readArguments = requiredReadArgumentsOf(read.readArgumentOf, args).pipe(
    Option.map((required) => ({
      ...read.fixedArguments,
      ...required,
      ...givenReadArgumentsOf(read.optionalReadArgumentOf, args),
    }))
  );
  const resultText = Option.isSome(readArguments)
    ? yield* readOf(readArguments.value)
    : Option.none<string>();
  const target = resultText.pipe(
    Option.flatMap((text) =>
      read.firstOf === undefined
        ? Option.some(text)
        : firstObjectIn(text, read.firstOf)
    ),
    Option.flatMap((text) => {
      const when = Option.getOrUndefined(
        read.whenField === undefined
          ? Option.none()
          : shownWhenIn(text, read.whenField)
      );
      return shownFieldIn(
        text,
        read.nameField,
        when === undefined
          ? maxShownNameWithoutTimeCharacters
          : shownTargetCharacterBudget - when.length
      ).pipe(Option.map((name): ReadTarget => ({ name, when })));
    }),
    Option.getOrUndefined
  );
  return mcpNameSummaryOf({
    summary:
      target === undefined
        ? codeSummaryOf(call)
        : codeSummaryOf({
            entry,
            ownerZone: call.ownerZone,
            input: {
              ...input,
              arguments: {
                ...args,
                [read.targetArgument]: shownTargetOf(target),
              },
            },
          }),
    displayName: entry.displayName,
    read,
    target,
  });
});

const readSummaryOf = (call: SummarizedCall<McpApprovalRead>) => {
  const { read } = call;
  switch (read._tag) {
    case "Titles": {
      return titleSummaryOf({ ...call, read });
    }
    case "Changes": {
      return changeSummaryOf({ ...call, read });
    }
    case "Name": {
      return nameSummaryOf({ ...call, read });
    }
    default: {
      return read satisfies never;
    }
  }
};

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
  const ownerZone = yield* services.ownerTimeZone;
  const call = { entry, ownerZone, input, read, readOf };
  return Option.some(
    yield* readSummaryOf(call).pipe(
      Effect.catchDefect((defect) =>
        Effect.logWarning("The Owner Summary was not read", {
          reason: failureReasonOf(defect),
        }).pipe(Effect.as(unreadSummaryOf(call)))
      )
    )
  );
});
