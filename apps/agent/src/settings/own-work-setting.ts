import { Effect, Schema } from "effect";

import { valueArgument } from "../approval/deciding-values.ts";
import type { DecidingArguments } from "../approval/deciding-values.ts";
import { OwnWorkModeSchema } from "../own-work/own-work-state.ts";
import type { OwnWorkMode } from "../own-work/own-work-state.ts";
import { withPreferenceUndo } from "../receipt/preference-undo.ts";
import { spokenChange } from "../receipt/spoken-change.ts";
import { sameTarget } from "../receipt/target-label.ts";
import { failingWith } from "./setting.ts";
import type { Setting, SettingServices, SettingTarget } from "./setting.ts";

export const ownWorkNotChangedMessage =
  "The pause of your own work was not changed. Tell the Owner that you could not change it, and that /pause and /resume work without you.";

export const ownWorkFields = {
  ownWork: Schema.optionalKey(
    OwnWorkModeSchema.pipe(
      Schema.annotate({
        description:
          "With op own_work: paused holds all work that you start by yourself, on starts it again.",
      })
    )
  ),
};

const failing = failingWith(() => ownWorkNotChangedMessage);

const changeWordsOf = {
  paused: {
    label: "pause of your own work",
    summary: "Pause all work that you start by yourself",
    spoken: spokenChange("pause", "what I do by myself", ["paused"]),
  },
  on: {
    label: "resume of your own work",
    summary: "Start your own work again",
    spoken: spokenChange("resume", "what I do by myself", ["resumed"]),
  },
} as const satisfies Record<OwnWorkMode, object>;

const resumeWordNeeded: DecidingArguments = [
  { argument: "ownWork", deciding: { _tag: "Text", forms: ["resume"] } },
];

const readTargetOf = ({ preferences }: SettingServices): SettingTarget => ({
  label: {},
  approvalSummary: "Show if your own work is paused",
  work: () =>
    preferences.ownWork.pipe(
      Effect.map(({ mode }) => ({ ownWork: mode, changed: false })),
      failing
    ),
});

const changeTargetOf = (
  services: SettingServices,
  mode: OwnWorkMode
): SettingTarget => {
  const { preferences, eventId } = services;
  const { label, summary, spoken } = changeWordsOf[mode];
  return {
    label: sameTarget(label, spoken),
    approvalSummary: summary,
    work: ({ toolCallId }) =>
      withPreferenceUndo(
        services,
        {
          key: "own_work",
          eventId,
          toolCallId,
          valueWhenUnset: JSON.stringify("on" satisfies OwnWorkMode),
        },
        preferences.setOwnWork(mode, eventId)
      ).pipe(
        Effect.map(({ changed }) => ({ ownWork: mode, changed })),
        failing
      ),
  };
};

export const ownWorkSetting = (
  services: SettingServices,
  { ownWork }: { readonly ownWork?: OwnWorkMode }
): Setting => ({
  reads: ownWork === undefined,
  undoable: ownWork !== undefined,
  decidingValues: Effect.succeed(
    valueArgument("ownWork", ownWorkFields.ownWork, ownWork)
  ),
  ...(ownWork === "on"
    ? {
        ownerValuesNeeded: ({ readOutsideText }) =>
          Effect.succeed(readOutsideText ? resumeWordNeeded : []),
      }
    : {}),
  target: Effect.succeed(
    ownWork === undefined
      ? readTargetOf(services)
      : changeTargetOf(services, ownWork)
  ),
});
