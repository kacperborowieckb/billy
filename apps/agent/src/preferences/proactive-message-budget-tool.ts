import { Effect, Schema } from "effect";

import { countOf } from "../approval/approval-summary.ts";
import { valueArgument } from "../approval/deciding-values.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { TurnProgress } from "../personal-agent/turn-progress.ts";
import type { ChangeUndos } from "../receipt/change-undos.ts";
import { withPreferenceUndo } from "../receipt/preference-undo.ts";
import { sameTarget } from "../receipt/target-label.ts";
import type { Redactor } from "../tracing/redactor.ts";
import type { OwnerPreferences } from "./owner-preferences.ts";
import {
  maxProactiveMessageBudget,
  ProactiveMessageBudgetSchema,
} from "./proactive-message-budget.ts";

export const proactiveMessageBudgetToolName = "proactive_message_budget";

export const proactiveMessageBudgetNotChangedMessage =
  "The Budget was not changed. Tell the Owner that you could not change it.";

export const invalidProactiveMessageBudgetMessage = `The Budget was not changed. Give sends as a whole number from 0 to ${maxProactiveMessageBudget}.`;

export interface ProactiveMessageBudgetToolServices {
  readonly preferences: OwnerPreferences["Service"];
  readonly undos: ChangeUndos["Service"];
  readonly defaultSends: number;
  readonly progress: TurnProgress["Service"];
  readonly redactor: Redactor["Service"];
}

const ProactiveMessageBudgetInput = Schema.Struct({
  sends: Schema.optionalKey(
    Schema.Number.pipe(
      Schema.annotate({
        description:
          "How many Proactive Messages you may send in one local day of the Owner. Give it to change the Budget; leave it out to read the Budget.",
      })
    )
  ),
});

type BudgetRequest =
  | { readonly _tag: "Read" }
  | { readonly _tag: "Set"; readonly sends: number };

const requestedBudget = ({
  sends,
}: typeof ProactiveMessageBudgetInput.Type): Effect.Effect<
  BudgetRequest,
  ToolFailed
> => {
  if (sends === undefined) {
    return Effect.succeed({ _tag: "Read" });
  }
  return Schema.is(ProactiveMessageBudgetSchema)(sends)
    ? Effect.succeed({ _tag: "Set", sends })
    : Effect.fail(
        new ToolFailed({ message: invalidProactiveMessageBudgetMessage })
      );
};

export const proactiveMessageBudgetTool = (
  {
    preferences,
    undos,
    defaultSends,
    progress,
    redactor,
  }: ProactiveMessageBudgetToolServices,
  eventId: string
) =>
  recordedTool(
    { eventId, progress, redactor },
    {
      name: proactiveMessageBudgetToolName,
      callClass: "Read",
      decidingValues: ({ sends }) =>
        Effect.succeed(
          valueArgument(
            "sends",
            ProactiveMessageBudgetInput.fields.sends,
            sends
          )
        ),
      callClassOfInput: ({ sends }) =>
        sends === undefined ? "Read" : "Undoable",
      change: {
        words: "change to the message Budget",
        reads: ({ sends }) => sends === undefined,
      },
      undoable: ({ sends }) => sends !== undefined,
      resolve: requestedBudget,
      targetLabel: (request) =>
        request._tag === "Read"
          ? {}
          : sameTarget(
              `change to the message Budget, ${countOf(request.sends, "message", "messages")} a day`
            ),
      approvalSummary: (request) =>
        request._tag === "Read"
          ? "Show the Budget of Proactive Messages"
          : `Set the Budget of Proactive Messages to ${countOf(request.sends, "message", "messages")} a day`,
      ability: {
        group: "Settings",
        hint: "Read or change how many Proactive Messages a day you may send.",
      },
      description:
        "Read or change the Budget of the Owner: the most Proactive Messages that you send in one local day. Call it with no input to read it. To change it, give sends as a whole number. For example, when the Owner says to message them at most twice a day, give sends 2. A Proactive Message over the Budget is not sent alone: it goes into the next Brief. The Brief still comes. Reminders and Scheduled Tasks that the Owner set do not count. It returns the Budget, its source (owner or default), and whether it changed.",
      inputSchema: ProactiveMessageBudgetInput,
      failureMessage: proactiveMessageBudgetNotChangedMessage,
      work: Effect.fnUntraced(function* budgetEffect(request, { toolCallId }) {
        if (request._tag === "Read") {
          const current =
            yield* preferences.proactiveMessageBudget(defaultSends);
          return { ...current, changed: false };
        }
        return yield* withPreferenceUndo(
          { preferences, undos },
          { key: "proactive_message_budget", eventId, toolCallId },
          preferences.setProactiveMessageBudget(
            request.sends,
            defaultSends,
            eventId
          )
        );
      }),
    }
  );
