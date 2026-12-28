import { ownWorkPauseMeaning } from "../own-work/own-work-text.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type {
  RecordedToolServices,
  WorkCall,
} from "../personal-agent/recorded-tool.ts";
import { detailLevels } from "../preferences/detail-level.ts";
import { identityPresetTitles } from "../preferences/identity-preset.ts";
import type { ChangeWords } from "../receipt/tool-change.ts";
import type { BriefSettingServices } from "./brief-changes.ts";
import { briefSetting } from "./brief-setting.ts";
import { detailLevelList, detailLevelSetting } from "./detail-level-setting.ts";
import { identityPresetSetting, voiceList } from "./identity-preset-setting.ts";
import { messageBudgetSetting } from "./message-budget-setting.ts";
import type { MessageBudgetServices } from "./message-budget-setting.ts";
import { mutesSetting } from "./mutes-setting.ts";
import type { MutesServices } from "./mutes-setting.ts";
import { ownWorkSetting } from "./own-work-setting.ts";
import { quietHoursSetting } from "./quiet-hours-setting.ts";
import type { Setting, SettingTarget } from "./setting.ts";
import {
  SettingsInputSchema,
  ShownSettingsInputSchema,
} from "./settings-input.ts";
import type { SettingsInput } from "./settings-input.ts";
import { settingOpOf, settingsToolName } from "./settings-names.ts";
import type { SettingOp } from "./settings-names.ts";
import { timeZoneSetting } from "./time-zone-setting.ts";

export const settingNotChangedMessage =
  "The setting was not changed. Tell the Owner that you could not change it.";

export type SettingsToolServices = BriefSettingServices &
  MessageBudgetServices &
  MutesServices &
  Pick<RecordedToolServices, "progress" | "redactor">;

const changeWords = {
  time_zone: "change to the time zone",
  quiet_hours: "change to Quiet Hours",
  message_budget: "change to the message Budget",
  identity_preset: "change to the Identity Preset",
  detail_level: "change to the Detail Level",
  mutes: "change to a mute",
  own_work: "change to the pause of your own work",
  brief: "change to the Brief",
} as const satisfies Record<SettingOp, ChangeWords>;

const changeWordsOf = (input: unknown): ChangeWords => {
  const op = settingOpOf(input);
  return op === undefined ? "change to a setting" : changeWords[op];
};

const settingOf = (
  services: SettingsToolServices,
  input: SettingsInput
): Setting => {
  switch (input.op) {
    case "time_zone": {
      return timeZoneSetting(services, input);
    }
    case "quiet_hours": {
      return quietHoursSetting(services, input);
    }
    case "message_budget": {
      return messageBudgetSetting(services, input);
    }
    case "identity_preset": {
      return identityPresetSetting(services, input);
    }
    case "detail_level": {
      return detailLevelSetting(services, input);
    }
    case "mutes": {
      return mutesSetting(services, input);
    }
    case "own_work": {
      return ownWorkSetting(services, input);
    }
    case "brief": {
      return briefSetting(services, input);
    }
    default: {
      return input satisfies never;
    }
  }
};

const description = `Change one setting of the Owner: op time_zone with timeZone, quiet_hours with start and end as HH:mm, message_budget with sends, identity_preset with preset, detail_level with detailLevel, mutes with action and, when needed, scope, openLoopIds, kind, or goalPlanIds, own_work with ownWork, or brief with brief, briefRepeat, briefContent, or extraBriefAt. Give no input of another op. Only quiet_hours, message_budget, mutes, own_work, and brief can also read: you see the time zone, the Identity Preset, and the Detail Level in every Turn. The result says whether the setting changed.
time_zone: it decides the local date and time that you see in every Turn. A name that is not an IANA time zone name changes nothing.
quiet_hours: the local time when you send no Proactive Message. With no start and no end it returns the Quiet Hours and their source (owner or default). The start must differ from the end. A Brief that was at the old end moves to the new end.
message_budget: the most Proactive Messages that you send in one local day. With no sends it returns the Budget and its source. The Brief still comes.
identity_preset: the voice of every message that you write. ${voiceList} Write your reply after the change in the returned voice.
detail_level: how much you say in every message, apart from the voice. ${detailLevelList} It changes no number of messages. Write your reply after the change at the new level.
mutes: fewer follow-ups for an Open Loop, for a kind of Open Loop, or for a goal. A muted goal gets its help only in the Brief. The default scope is open_loops. An undo with scope kind also removes the Open Loop mutes of those kinds.
own_work: one switch for all work that you start with no message of the Owner. ${ownWorkPauseMeaning} Set it to paused when the Owner tells you to stop or pause what you do by yourself, and to on only when the Owner asks for it. With no ownWork it returns the state. Code adds the button for the other state under your reply.
brief: the morning message that you send by yourself. With no other input it returns if the Brief is on, its time, and its content. A wish for a morning summary or a daily overview is a change of the Brief, so never set a Scheduled Task for it. Turn the Brief off, on, or change its time or content only when the Owner asks. "Send it now" and "send it in 5 minutes" are extraBriefAt: it sends one more Brief and does not change the daily one.`;

export const settingsTool = (services: SettingsToolServices) =>
  recordedTool(services, {
    name: settingsToolName,
    callClass: "Read",
    callClassOfInput: (input) =>
      settingOf(services, input).reads ? "Read" : "Undoable",
    decidingValues: (input) => settingOf(services, input).decidingValues,
    change: {
      wordsOf: changeWordsOf,
      reads: (input) => settingOf(services, input).reads,
    },
    undoable: (input) => settingOf(services, input).undoable,
    storesStandingInstruction: ({ briefContent }) =>
      typeof briefContent === "string" ? { texts: [briefContent] } : undefined,
    ownerValuesNeededOf: (input, run) =>
      settingOf(services, input).ownerValuesNeeded?.(run),
    fixTarget: {
      keyOf: (input) =>
        JSON.stringify([input.op, settingOf(services, input).fixKey ?? ""]),
      isMiss: () => false,
    },
    resolve: (input) => settingOf(services, input).target,
    targetLabel: ({ label }) => label,
    approvalSummary: (target) => target.approvalSummary,
    actionSummary: (target) => target.actionSummary ?? target.approvalSummary,
    ability: {
      group: "Settings",
      hint: `Set the time zone, change how you sound (${identityPresetTitles.join(", ")}) and how much you say (${detailLevels.join(", ")}), read or change the Quiet Hours and how many Proactive Messages a day you may send, send fewer follow-ups when the Owner says "less of this", pause or resume all work that you start by yourself, and change the time or the content of the Brief, turn it off or on, or send one now.`,
    },
    description,
    inputSchema: SettingsInputSchema,
    shownInputSchema: ShownSettingsInputSchema,
    failureMessage: settingNotChangedMessage,
    work: (target: SettingTarget, call: WorkCall) => target.work(call),
  });
