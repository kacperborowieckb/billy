import { Option, Schema } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { decodeGoalJobAnswer } from "../goal-work/finish-goal-job-tool.ts";
import type { GoalJobAnswer } from "../goal-work/finish-goal-job-tool.ts";
import type { GoalTurn } from "../goal-work/goal-turn.ts";
import type { ModelReply } from "../model-gateway/model-gateway.ts";
import {
  FinishJobInput,
  finishJobToolName,
  KeepWorkingInputOf,
  keepWorkingToolName,
} from "./job-turn-tools.ts";
import type { FinishedJob } from "./job-turn-tools.ts";
import { WaitUntilInputOf, waitUntilToolName } from "./wait-until-tool.ts";
import type { WaitUntilInput } from "./wait-until-tool.ts";

interface TurnOfReply {
  readonly behavior: BehaviorConfig;
  readonly goal: GoalTurn | undefined;
}

export const noEndingToolReason = `The step ended with no call of ${keepWorkingToolName}, ${waitUntilToolName}, or ${finishJobToolName}`;

export type JobTurnEnding =
  | { readonly _tag: "Continue"; readonly notepad: string }
  | { readonly _tag: "Finish"; readonly finished: FinishedJob }
  | {
      readonly _tag: "FinishGoal";
      readonly goal: GoalTurn;
      readonly answer: GoalJobAnswer;
      readonly input: string;
    }
  | ({ readonly _tag: "Wait" } & WaitUntilInput)
  | { readonly _tag: "Failed"; readonly reason: string };

export type KeptEnding = Exclude<JobTurnEnding, { readonly _tag: "Failed" }>;

const decodeJsonWith =
  <Value>(schema: Schema.Codec<Value, unknown>) =>
  (input: string) =>
    Schema.decodeUnknownOption(Schema.fromJsonString(schema))(input);

const finishOf = (
  input: string,
  goal: GoalTurn | undefined
): Option.Option<JobTurnEnding> =>
  goal === undefined || goal.isFormErrand
    ? Option.map(decodeJsonWith(FinishJobInput)(input), (finished) => ({
        _tag: "Finish",
        finished,
      }))
    : Option.map(decodeGoalJobAnswer(input), (answer) => ({
        _tag: "FinishGoal",
        goal,
        answer,
        input,
      }));

export const endingOfReply = (
  reply: ModelReply,
  { behavior, goal }: TurnOfReply
): JobTurnEnding => {
  const [ended] = reply.endedWith;
  if (ended?.name === finishJobToolName) {
    return Option.getOrElse(finishOf(ended.input, goal), () => ({
      _tag: "Failed",
      reason: noEndingToolReason,
    }));
  }
  if (ended?.name === keepWorkingToolName) {
    return Option.match(
      decodeJsonWith(KeepWorkingInputOf(behavior.jobNotepadMaxCharacters))(
        ended.input
      ),
      {
        onNone: () => ({ _tag: "Failed", reason: noEndingToolReason }),
        onSome: ({ notepad }) => ({ _tag: "Continue", notepad }),
      }
    );
  }
  if (ended?.name === waitUntilToolName) {
    return Option.match(
      decodeJsonWith(WaitUntilInputOf(behavior.jobNotepadMaxCharacters))(
        ended.input
      ),
      {
        onNone: () => ({ _tag: "Failed", reason: noEndingToolReason }),
        onSome: (wait) => ({ _tag: "Wait", ...wait }),
      }
    );
  }
  return { _tag: "Failed", reason: noEndingToolReason };
};
