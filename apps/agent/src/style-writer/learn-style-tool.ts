import { Cause, Effect, Option, Schema, Semaphore } from "effect";

import { noDecidingValues } from "../approval/deciding-values.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import {
  agentTool,
  effectInputSchema,
  NoToolInput,
  ToolFailed,
} from "../model-gateway/agent-tool.ts";
import { toolOutputsOfTool } from "../personal-agent/tool-steps.ts";
import type { TurnProgress } from "../personal-agent/turn-progress.ts";
import type { AppliedStyleChange } from "../profile/style-change.ts";
import { spokenChange } from "../receipt/spoken-change.ts";
import { changing } from "../receipt/tool-change.ts";
import type { ChangeResult, SavedItem } from "../receipt/tool-change.ts";
import type { Redactor } from "../tracing/redactor.ts";
import { learnStyleToolName } from "./learn-style-tool-name.ts";
import { StyleLearningOutputSchema } from "./style-learning-output.ts";
import type { StyleLearningOutput } from "./style-learning-output.ts";
import type { StyleLearning, StyleRun } from "./style-learning.ts";

export const learnStyleOtherTurnMessage = `You can call ${learnStyleToolName} only in the reply to a message of the Owner. Nothing was saved. Never say that you saved a rule.`;

export const learnStyleFailedMessage =
  "Nothing was saved. Never say that you saved a rule.";

const habitLines: Readonly<Record<AppliedStyleChange["change"], string>> = {
  added: "New habit",
  replaced: "Changed habit",
  removed: "Dropped habit",
};

const habitVerbs = {
  added: "learn",
  replaced: "change",
  removed: "remove",
} as const satisfies Record<AppliedStyleChange["change"], string>;

const savedAs = ({ change, entryId, replacedEntryId }: AppliedStyleChange) =>
  replacedEntryId === undefined
    ? `${change} style rule ${entryId}`
    : `replaced style rule ${replacedEntryId} with ${entryId}`;

const decodeOutput = Schema.decodeUnknownOption(StyleLearningOutputSchema);

const savedItemsOf = (output: unknown): readonly SavedItem[] =>
  Option.match(decodeOutput(output), {
    onNone: () => [],
    onSome: (decoded) =>
      decoded.status === "saved"
        ? decoded.changes
            .filter(({ source }) => source === "agent")
            .map((change) => ({
              ownerLine: `${habitLines[change.change]}: ${change.text}`,
              savedAs: savedAs(change),
              spoken: spokenChange(
                habitVerbs[change.change],
                `this habit: ${change.text}`,
                [change.text]
              ),
            }))
        : [],
  });

const changeResultOfOutput = (output: StyleLearningOutput): ChangeResult => {
  switch (output.status) {
    case "saved": {
      return output.changes.some(({ source }) => source === "owner")
        ? "ran"
        : "listed_as_saved";
    }
    case "not_saved": {
      return "not_run";
    }
    default: {
      return "changed_nothing";
    }
  }
};

const changeResultOf = (output: unknown): ChangeResult =>
  Option.match(decodeOutput(output), {
    onNone: () => "unconfirmed",
    onSome: changeResultOfOutput,
  });

export interface LearnStyleToolServices {
  readonly learning: StyleLearning;
  readonly progress: TurnProgress["Service"];
  readonly redactor: Redactor["Service"];
}

export interface StyleSignalTurn {
  readonly eventId: string;
  readonly burstEventIds: Option.Option<readonly [string, ...string[]]>;
  readonly behavior: BehaviorConfig;
  readonly localToolNames: () => ReadonlySet<string>;
}

export const learnStyleTool = (
  { learning, progress, redactor }: LearnStyleToolServices,
  { eventId, burstEventIds, behavior, localToolNames }: StyleSignalTurn
) => {
  const oneAtATime = Semaphore.makeUnsafe(1);

  const callOf = (toolCallId: string) => ({
    eventId,
    toolCallId,
    toolName: learnStyleToolName,
    input: {},
    redactor,
  });

  const learn = Effect.fnUntraced(function* learn(
    toolCallId: string,
    burst: readonly [string, ...string[]]
  ) {
    const run: StyleRun = {
      eventId,
      toolCallId,
      behavior,
      burstEventIds: burst,
      newestEventId: burst.at(-1) ?? burst[0],
      localToolNames: localToolNames(),
      earlierOutputs: toolOutputsOfTool(
        yield* progress.completedFor(eventId),
        learnStyleToolName
      ),
    };
    const proposal = yield* learning.propose(run);
    const output = yield* progress.recordingToolCall(
      callOf(toolCallId),
      learning.apply(run, proposal)
    );
    if (proposal._tag !== "WithoutRun") {
      yield* learning.meter(run, output);
    }
    return output;
  });

  const failedWith = (cause: Cause.Cause<unknown>, toolCallId: string) => {
    const refusal = Cause.findErrorOption(cause).pipe(
      Option.filter((error) => error instanceof ToolFailed)
    );
    const failure = Option.getOrElse(
      refusal,
      () => new ToolFailed({ message: learnStyleFailedMessage })
    );
    return progress
      .recordFailedToolCall(callOf(toolCallId), failure.message)
      .pipe(
        Effect.andThen(
          Option.isSome(refusal)
            ? Effect.void
            : Effect.logWarning("The style rules were not changed", cause)
        ),
        Effect.catchCause((recordingCause) =>
          Effect.logWarning(
            "The failed call of the signal tool was not recorded",
            recordingCause
          )
        ),
        Effect.andThen(Effect.fail(failure))
      );
  };

  return agentTool({
    ability: {
      group: "Profile",
      hint: "Learn, change, or drop a rule for how you write or act.",
      core: true,
    },
    description:
      "Tell code that the messages of the Owner call for a change of your style rules. It takes no input. Code then reads only the Owner's own messages, writes, changes, or removes the style rules, and returns what changed. Follow the rules at once.",
    inputSchema: effectInputSchema(NoToolInput),
    callClass: "Undoable",
    decidingValues: noDecidingValues,
    standingInstruction: {
      isInput: Schema.is(NoToolInput),
      of: () => ({ texts: [] }),
    },
    approvalSummary: {
      isInput: Schema.is(NoToolInput),
      of: () => Effect.succeed("Learn a habit from your messages"),
    },
    changeOf: () => changing("save of a habit"),
    isHousekeeping: () => true,
    changeResultOf,
    savedItemsOf,
    execute: (_input, { toolCallId, modelStepKey }) =>
      Effect.gen(function* learnStyleEffect() {
        yield* progress.markModelStep(eventId, modelStepKey);
        if (Option.isNone(burstEventIds)) {
          return yield* new ToolFailed({ message: learnStyleOtherTurnMessage });
        }
        return yield* learn(toolCallId, burstEventIds.value);
      }).pipe(
        Effect.catchCause((cause) => failedWith(cause, toolCallId)),
        oneAtATime.withPermits(1)
      ),
  });
};
