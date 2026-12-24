import { Effect } from "effect";

import { sourceDaysOf } from "../code-mode/run-script-tool.ts";
import { resultOfOutcome } from "../code-mode/script-reads.ts";
import { maxReadResultCharacters } from "../code-mode/script-runner.ts";
import { freezeMcpRead } from "../mcp/freeze-mcp-read.ts";
import { requestReconnect } from "../mcp/mcp-call-reconnect.ts";
import { callMcpToolToolName } from "../mcp/mcp-tool-names.ts";
import { reconnectInstruction } from "../mcp/mcp-tool-services.ts";
import type { McpToolServices } from "../mcp/mcp-tool-services.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import type { ScriptReadResult } from "../model-gateway/script-read.ts";
import type { WorkCall } from "../personal-agent/recorded-tool.ts";
import { routineTodayOf } from "../routine/routine-today.ts";
import { refuseStuckDays } from "./page-query.ts";
import type { PageRefused } from "./page-refused.ts";
import type {
  DeclaredResearch,
  DeclaredServiceSource,
  DeclaredSource,
  FrozenQuery,
  FrozenServiceSource,
  LiveSource,
} from "./page-source.ts";
import type {
  PageSourceServices,
  ReadService,
  ServiceAnswer,
} from "./read-page-source.ts";
import {
  argumentsOnDay,
  hasUnknownRelativeDate,
  relativeDateGrammar,
} from "./relative-dates.ts";

export const notAPageReadMessage =
  "A page can only use a tool that reads. This call changes something, so no page is made with it.";

export const unknownRelativeDateMessage = `An argument holds a date in {{ }} that code does not know. Use ${relativeDateGrammar}.`;

export const readItYourselfFirst = `This read waits for the Owner, so it did not run. Make the same read with ${callMcpToolToolName} yourself, so that the Owner can tap, and make the page after it.`;

interface FreezingServices {
  readonly mcp: McpToolServices;
  readonly sources: Pick<PageSourceServices, "ownerTimeZone">;
}

const frozenServiceSourceOf = Effect.fnUntraced(function* frozenServiceSourceOf(
  { mcp, sources }: FreezingServices,
  source: DeclaredServiceSource,
  eventId: string
) {
  if (hasUnknownRelativeDate(source.read.arguments)) {
    return yield* new ToolFailed({ message: unknownRelativeDateMessage });
  }
  const { read } = yield* freezeMcpRead(mcp, {
    call: {
      ...source.read,
      arguments: argumentsOnDay(
        source.read.arguments,
        yield* sourceDaysOf(sources)
      ),
    },
    eventId,
    notAReadMessage: notAPageReadMessage,
  });
  return {
    ...source,
    read: {
      ...source.read,
      arguments: Object.fromEntries(
        Object.entries(source.read.arguments).filter(([name]) =>
          Object.hasOwn(read.arguments, name)
        )
      ),
      expectedFingerprint: read.expectedFingerprint,
    },
  } satisfies FrozenServiceSource;
});

const queryThatStaysCurrent = Effect.fnUntraced(function* queryThatStaysCurrent(
  { sources: { ownerTimeZone } }: FreezingServices,
  source: FrozenQuery
) {
  yield* refuseStuckDays(source);
  const { to, ...openEndedQuery } = source.query;
  const { from, compareTo } = openEndedQuery;
  const runsUntilNow =
    to === (yield* routineTodayOf(ownerTimeZone)) &&
    from !== to &&
    compareTo === undefined;
  return runsUntilNow ? { ...source, query: openEndedQuery } : source;
});

export const frozenLiveSourceOf = (
  services: FreezingServices,
  source: Exclude<DeclaredSource, DeclaredResearch>,
  eventId: string
): Effect.Effect<LiveSource, PageRefused | ToolFailed> => {
  switch (source.kind) {
    case "service": {
      return frozenServiceSourceOf(services, source, eventId);
    }
    case "query": {
      return queryThatStaysCurrent(services, source);
    }
    case "script": {
      return Effect.succeed(source);
    }
    default: {
      return source satisfies never;
    }
  }
};

const signInKinds: ReadonlySet<string> = new Set([
  "needs_sign_in",
  "insufficient_scope",
]);

const unreadBecause = (detail: string): ServiceAnswer => ({
  _tag: "Unread",
  problem: detail,
  detail,
});

const needsSignIn = (result: ScriptReadResult) =>
  result.status === "failed" && signInKinds.has(result.kind);

const answerOfResult = (result: ScriptReadResult): ServiceAnswer => {
  switch (result.status) {
    case "ok": {
      return result.text.length > maxReadResultCharacters
        ? unreadBecause("the service gave too much text; read less in one call")
        : { _tag: "Read", result };
    }
    case "needs_owner": {
      return unreadBecause(readItYourselfFirst);
    }
    case "refused": {
      return unreadBecause(`code refused the read (${result.reason})`);
    }
    case "failed": {
      return unreadBecause(
        needsSignIn(result)
          ? `the read failed (${result.kind}). ${reconnectInstruction}`
          : `the read failed (${result.kind})`
      );
    }
    default: {
      return result satisfies never;
    }
  }
};

export const serviceReadOfTurn =
  (
    mcp: McpToolServices,
    {
      toolCallId,
      modelStepKey,
      nestedCalls,
    }: Pick<WorkCall, "modelStepKey" | "nestedCalls" | "toolCallId">
  ): ReadService =>
  ({ read, source, eventId }) => {
    if (nestedCalls === undefined) {
      return Effect.succeed(
        unreadBecause("a page with a service can be made only in a reply")
      );
    }
    const { connection, tool, arguments: args } = read;
    return nestedCalls
      .runRead({
        toolCallId: `${toolCallId}-source-${source}`,
        toolName: callMcpToolToolName,
        input: { connection, tool, arguments: args },
        modelStepKey,
      })
      .pipe(
        Effect.map(resultOfOutcome),
        Effect.tap((result) =>
          needsSignIn(result)
            ? requestReconnect(mcp, eventId, connection)
            : Effect.void
        ),
        Effect.map(answerOfResult)
      );
  };
