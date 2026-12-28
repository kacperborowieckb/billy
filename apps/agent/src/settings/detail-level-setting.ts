import { Effect, Schema } from "effect";

import { valueArgument } from "../approval/deciding-values.ts";
import {
  DetailLevelSchema,
  detailLevelMeanings,
  detailLevels,
} from "../preferences/detail-level.ts";
import type { DetailLevel } from "../preferences/detail-level.ts";
import { withPreferenceUndo } from "../receipt/preference-undo.ts";
import { spokenChange } from "../receipt/spoken-change.ts";
import { sameTarget } from "../receipt/target-label.ts";
import { failingWith } from "./setting.ts";
import type { Setting, SettingServices } from "./setting.ts";

export const detailLevelNotChangedMessage =
  "The Detail Level was not changed. Tell the Owner that you could not change how much you say.";

export const detailLevelFields = {
  detailLevel: DetailLevelSchema.pipe(
    Schema.annotate({
      description:
        "With op detail_level: how much you say from now on in every message.",
    })
  ),
};

export const detailLevelList = detailLevels
  .map((level) => `${level}: ${detailLevelMeanings[level]}`)
  .join(" ");

export const detailLevelSetting = (
  services: SettingServices,
  { detailLevel }: { readonly detailLevel: DetailLevel }
): Setting => {
  const { preferences, eventId } = services;
  return {
    reads: false,
    undoable: true,
    decidingValues: Effect.succeed(
      valueArgument("detailLevel", DetailLevelSchema, detailLevel)
    ),
    target: Effect.succeed({
      label: sameTarget(
        `change to the Detail Level, ${detailLevel}`,
        spokenChange("change", `how much I say to ${detailLevel}`, [
          detailLevel,
        ])
      ),
      approvalSummary: `Change how much I say to ${detailLevel}`,
      work: ({ toolCallId }) =>
        withPreferenceUndo(
          services,
          { key: "detail_level", eventId, toolCallId },
          preferences.setDetailLevel(detailLevel, eventId)
        ).pipe(
          Effect.map(({ level, changed }) => ({
            detailLevel: level,
            changed,
            meaning: detailLevelMeanings[level],
          })),
          failingWith(() => detailLevelNotChangedMessage)
        ),
    }),
  };
};
