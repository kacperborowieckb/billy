import { Effect, Schema } from "effect";

import { targetArguments, valueArgument } from "../approval/deciding-values.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import { targetTitle } from "../receipt/target-label.ts";
import { changing } from "../receipt/tool-change.ts";
import { periodText } from "./routine-period.ts";
import { routineRecordsOf } from "./routine-records.ts";
import { answerCheckInToolName } from "./routine-tool-names.ts";
import type { Routines } from "./routines.ts";

export { answerCheckInToolName };

export const checkInAnswers = ["done", "skipped"] as const;

export const CheckInAnswerInput = Schema.Struct({
  routineId: Schema.String,
  routineVersion: Schema.Int,
  routineName: Schema.String,
  period: Schema.String.pipe(
    Schema.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/u))
  ),
  answer: Schema.Literals(checkInAnswers),
});

export type CheckInAnswerCall = typeof CheckInAnswerInput.Type;

export const checkInLineOf = ({
  routineName,
  period,
  answer,
}: Pick<CheckInAnswerCall, "routineName" | "period" | "answer">) =>
  `${routineName}, ${periodText(period)}: ${answer}`;

export const checkInNotLoggedMessage = "The check-in answer was not logged.";

export const onlyFromTapMessage =
  "A check-in answer is logged only from a tap of its button.";

export interface AnswerCheckInServices extends RecordedToolServices {
  readonly routines: Routines["Service"];
}

export const answerCheckInTool = ({
  routines,
  ...recording
}: AnswerCheckInServices) =>
  recordedTool(recording, {
    name: answerCheckInToolName,
    callClass: "Undoable",
    change: changing("check-in answer"),
    resolve: (input: CheckInAnswerCall) => Effect.succeed(input),
    decidingValues: ({ routineId, answer }) =>
      routineRecordsOf(routines).pipe(
        Effect.map((records) => [
          ...targetArguments("routineId", [routineId], records),
          ...valueArgument("answer", CheckInAnswerInput.fields.answer, answer),
        ])
      ),
    approvalSummary: checkInLineOf,
    targetLabel: ({ routineName, period }) => ({
      ran: `check-in answer for ${targetTitle(routineName)}, ${periodText(period)}`,
    }),
    description: "Log the answer of a tapped check-in button.",
    inputSchema: CheckInAnswerInput,
    failureMessage: checkInNotLoggedMessage,
    work: Effect.fnUntraced(function* answerCheckInEffect(
      { routineId, routineVersion, period, answer },
      { ownerApproval }
    ) {
      if (ownerApproval === undefined) {
        return yield* new ToolFailed({ message: onlyFromTapMessage });
      }
      const answered = yield* routines.answerCheckIn({
        routineId,
        routineVersion,
        period,
        done: answer === "done",
        trustLevel: ownerApproval.questionTurn.trustLevel,
        sourceEventId: ownerApproval.questionTurn.turnEventId,
      });
      switch (answered._tag) {
        case "RoutineGone": {
          return yield* new ToolFailed({
            message: checkInNotLoggedMessage,
            reasonForOwner: "The Routine is gone",
          });
        }
        case "StaleVersion": {
          return yield* new ToolFailed({
            message: checkInNotLoggedMessage,
            reasonForOwner: "The Routine changed after this check-in was sent",
          });
        }
        case "Answered": {
          return { logged: answered.written };
        }
        default: {
          return answered satisfies never;
        }
      }
    }),
  });
