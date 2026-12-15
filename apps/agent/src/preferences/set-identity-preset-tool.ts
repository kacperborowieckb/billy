import { Effect, Schema } from "effect";

import { quoted } from "../approval/approval-summary.ts";
import { valueArgument } from "../approval/deciding-values.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { TurnProgress } from "../personal-agent/turn-progress.ts";
import type { ChangeUndos } from "../receipt/change-undos.ts";
import { withPreferenceUndo } from "../receipt/preference-undo.ts";
import { sameTarget } from "../receipt/target-label.ts";
import { changing } from "../receipt/tool-change.ts";
import type { Redactor } from "../tracing/redactor.ts";
import {
  identityPresetKeys,
  IdentityPresetSchema,
  identityPresetTexts,
  identityPresetTitles,
} from "./identity-preset.ts";
import type { IdentityPreset } from "./identity-preset.ts";
import type { OwnerPreferences } from "./owner-preferences.ts";

export const setIdentityPresetToolName = "set_identity_preset";

export const identityPresetNotChangedMessage =
  "The Identity Preset was not changed. Tell the Owner that you could not change it.";

export interface IdentityPresetToolServices {
  readonly preferences: OwnerPreferences["Service"];
  readonly undos: ChangeUndos["Service"];
  readonly progress: TurnProgress["Service"];
  readonly redactor: Redactor["Service"];
}

const SetIdentityPresetInput = Schema.Struct({
  preset: IdentityPresetSchema.pipe(
    Schema.annotate({ description: "The Identity Preset to use from now on." })
  ),
});

const voiceList = identityPresetKeys
  .map((preset) => `${preset}: ${identityPresetTexts[preset].voice}`)
  .join(" ");

const actionLineOf = (preset: IdentityPreset) => {
  const { title, sample } = identityPresetTexts[preset];
  return `Set the Identity Preset to ${title}, for example ${quoted(sample)}`;
};

export const setIdentityPresetTool = (
  { preferences, undos, progress, redactor }: IdentityPresetToolServices,
  eventId: string
) =>
  recordedTool(
    { eventId, progress, redactor },
    {
      name: setIdentityPresetToolName,
      callClass: "Undoable",
      undoable: () => true,
      resolve: ({ preset }) => Effect.succeed(preset),
      decidingValues: ({ preset }) =>
        Effect.succeed(valueArgument("preset", IdentityPresetSchema, preset)),
      change: changing("change to the Identity Preset"),
      targetLabel: (preset) =>
        sameTarget(
          `change to the Identity Preset, ${identityPresetTexts[preset].title}`
        ),
      approvalSummary: actionLineOf,
      ability: {
        group: "Settings",
        hint: `Change how you sound to an Identity Preset that the Owner picks: ${identityPresetTitles.join(", ")}.`,
      },
      description: `Set the Identity Preset of the Owner: the voice of every message that you write. ${voiceList} A preset never changes the length of a message. Call it when the Owner asks in words to change how you sound, with the preset that fits the request best. It returns the preset, its voice, and whether it changed. Write your reply after the change in the returned voice.`,
      inputSchema: SetIdentityPresetInput,
      failureMessage: identityPresetNotChangedMessage,
      work: Effect.fnUntraced(function* identityPresetEffect(
        preset,
        { toolCallId }
      ) {
        const result = yield* withPreferenceUndo(
          { preferences, undos },
          { key: "identity_preset", eventId, toolCallId },
          preferences.setIdentityPreset(preset, eventId)
        );
        return { ...result, voice: identityPresetTexts[result.preset].voice };
      }),
    }
  );
