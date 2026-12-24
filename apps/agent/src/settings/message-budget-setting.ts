import { Effect, Schema } from "effect";

import { countOf } from "../approval/approval-summary.ts";
import { valueArgument } from "../approval/deciding-values.ts";
import { ToolFailed } from "../model-gateway/tool-failed.ts";
import {
  maxProactiveMessageBudget,
  ProactiveMessageBudgetSchema,
} from "../preferences/proactive-message-budget.ts";
import { withPreferenceUndo } from "../receipt/preference-undo.ts";
import { spokenChange } from "../receipt/spoken-change.ts";
import { sameTarget } from "../receipt/target-label.ts";
import { failingWith } from "./setting.ts";
import type { Setting, SettingServices, SettingTarget } from "./setting.ts";

export const proactiveMessageBudgetNotChangedMessage =
  "The Budget was not changed. Tell the Owner that you could not change it.";

export const invalidProactiveMessageBudgetMessage = `The Budget was not changed. Give sends as a whole number from 0 to ${maxProactiveMessageBudget}.`;

export interface MessageBudgetServices extends SettingServices {
  readonly defaultSends: number;
}

export const messageBudgetFields = {
  sends: Schema.optionalKey(
    Schema.Finite.pipe(
      Schema.annotate({
        description:
          "With op message_budget: how many Proactive Messages you may send in one local day of the Owner, as a whole number.",
      })
    )
  ),
};

const failing = failingWith(() => proactiveMessageBudgetNotChangedMessage);

const readTargetOf = ({
  preferences,
  defaultSends,
}: MessageBudgetServices): SettingTarget => ({
  label: {},
  approvalSummary: "Show the Budget of Proactive Messages",
  work: () =>
    preferences.proactiveMessageBudget(defaultSends).pipe(
      Effect.map((current) => ({ ...current, changed: false })),
      failing
    ),
});

const changeTargetOf = (
  services: MessageBudgetServices,
  sends: number
): SettingTarget => {
  const { preferences, defaultSends, eventId } = services;
  const budget = `${countOf(sends, "message", "messages")} a day`;
  return {
    label: sameTarget(
      `change to the message Budget, ${budget}`,
      spokenChange("set", `my limit to ${budget}`, [budget, String(sends)])
    ),
    approvalSummary: `Set the Budget of Proactive Messages to ${budget}`,
    work: ({ toolCallId }) =>
      withPreferenceUndo(
        services,
        { key: "proactive_message_budget", eventId, toolCallId },
        preferences.setProactiveMessageBudget(sends, defaultSends, eventId)
      ).pipe(failing),
  };
};

const isBudget = Schema.is(ProactiveMessageBudgetSchema);

const targetOf = (
  services: MessageBudgetServices,
  sends: number | undefined
): Setting["target"] => {
  if (sends === undefined) {
    return Effect.succeed(readTargetOf(services));
  }
  return isBudget(sends)
    ? Effect.succeed(changeTargetOf(services, sends))
    : Effect.fail(
        new ToolFailed({ message: invalidProactiveMessageBudgetMessage })
      );
};

export const messageBudgetSetting = (
  services: MessageBudgetServices,
  { sends }: { readonly sends?: number }
): Setting => ({
  reads: sends === undefined,
  undoable: sends !== undefined,
  decidingValues: Effect.succeed(
    valueArgument("sends", messageBudgetFields.sends, sends)
  ),
  target: targetOf(services, sends),
});
