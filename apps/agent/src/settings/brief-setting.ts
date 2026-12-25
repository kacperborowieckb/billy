import { DateTime, Effect, Option, Schema } from "effect";

import { quoted } from "../approval/approval-summary.ts";
import { textArgument, valueArgument } from "../approval/deciding-values.ts";
import { ToolFailed } from "../model-gateway/tool-failed.ts";
import { clockNamesOf, spokenChange } from "../receipt/spoken-change.ts";
import { sameTarget } from "../receipt/target-label.ts";
import {
  instantOfLocalDueTime,
  localDueTimeFormat,
  LocalDueTimeSchema,
} from "../time/local-due-time.ts";
import { recurrenceText } from "../time/local-time-text.ts";
import { shortLocalTimeOf } from "../time/local-time.ts";
import { DailyOrWeeklyRuleSchema } from "../time/recurrence-rule.ts";
import type { DailyOrWeeklyRule } from "../time/recurrence-rule.ts";
import { makeBriefWork } from "./brief-changes.ts";
import type { BriefSettingServices } from "./brief-changes.ts";
import { failingWith } from "./setting.ts";
import type { Setting, SettingTarget } from "./setting.ts";
import { setTimeZoneCall, settingsWith } from "./settings-names.ts";

export const briefNotChangedMessage =
  "The Brief was not changed. Tell the Owner that you could not change it.";

export const severalBriefChangesMessage = `The Brief was not changed. Give one change in each call of ${settingsWith("brief")}: brief off, brief on with an optional briefRepeat, briefRepeat, briefContent, or extraBriefAt. Call it once for each change.`;

export const noTimeZoneForBriefMessage = `The time zone of the Owner is not known, so there is no Brief yet. Ask the Owner where they live or for their time zone, and call ${setTimeZoneCall}. Code makes the Brief then.`;

export const extraBriefTimeMessage = `No extra Brief was set, because the time is not a real local date and time in the form ${localDueTimeFormat}, or it has passed. Give now, or a time in the future.`;

const now = "now";

const ExtraBriefAtSchema = Schema.Union([
  Schema.Literal(now),
  LocalDueTimeSchema,
]);

export const briefFields = {
  brief: Schema.optionalKey(
    Schema.Literals(["on", "off"]).pipe(
      Schema.annotate({
        description:
          "With op brief: off when the Owner wants no Brief, on when they want it back. On keeps the earlier time and content.",
      })
    )
  ),
  briefRepeat: Schema.optionalKey(
    DailyOrWeeklyRuleSchema.pipe(
      Schema.annotate({
        description:
          'With op brief: the new time of the Brief in the local time of the Owner, for example {"_tag":"Daily","time":"07:30"}, or the weekdays on which it comes. It also turns the Brief on.',
      })
    )
  ),
  briefContent: Schema.optionalKey(
    Schema.NullOr(
      Schema.String.pipe(Schema.check(Schema.isPattern(/\S/u)))
    ).pipe(
      Schema.annotate({
        description:
          "With op brief: what the Owner wants in each Brief, in exactly the words of the Owner's message, because code refuses other words. It replaces the earlier wish. Give null for the usual content.",
      })
    )
  ),
  extraBriefAt: Schema.optionalKey(
    ExtraBriefAtSchema.pipe(
      Schema.annotate({
        description: `With op brief: now, or the local date and time of the Owner as ${localDueTimeFormat}, for one extra Brief. The daily Brief does not change.`,
      })
    )
  ),
};

const BriefInputSchema = Schema.Struct(briefFields);

type BriefInput = typeof BriefInputSchema.Type;

type BriefChange =
  | { readonly _tag: "Read" }
  | { readonly _tag: "Off" }
  | { readonly _tag: "On"; readonly rule: DailyOrWeeklyRule | undefined }
  | { readonly _tag: "Content"; readonly content: string | undefined }
  | {
      readonly _tag: "Extra";
      readonly at: typeof ExtraBriefAtSchema.Type;
    };

const changesOf = ({
  brief,
  briefRepeat,
  briefContent,
  extraBriefAt,
}: BriefInput): readonly BriefChange[] => [
  ...(brief === "off" ? [{ _tag: "Off" } as const] : []),
  ...(brief === "on" || briefRepeat !== undefined
    ? [{ _tag: "On", rule: briefRepeat } as const]
    : []),
  ...(briefContent === undefined
    ? []
    : [{ _tag: "Content", content: briefContent ?? undefined } as const]),
  ...(extraBriefAt === undefined
    ? []
    : [{ _tag: "Extra", at: extraBriefAt } as const]),
];

const failing = failingWith(() => briefNotChangedMessage);

const briefNames = [
  "brief",
  "morning message",
  "morning summary",
  "morning overview",
];

const extraDueAt = Effect.fnUntraced(function* extraDueAt(
  at: typeof ExtraBriefAtSchema.Type,
  timeZone: DateTime.TimeZone.Named
) {
  const current = yield* DateTime.now;
  if (at === now) {
    return DateTime.startOf(current, "minute");
  }
  const dueAt = instantOfLocalDueTime(at, timeZone);
  return Option.isSome(dueAt) &&
    DateTime.isGreaterThanOrEqualTo(
      dueAt.value,
      DateTime.startOf(current, "minute")
    )
    ? dueAt.value
    : yield* new ToolFailed({ message: extraBriefTimeMessage });
});

const targetOf = Effect.fnUntraced(function* targetOf(
  services: BriefSettingServices,
  change: BriefChange
) {
  const timeZone = yield* services.ownerTimeZone;
  if (Option.isNone(timeZone)) {
    return yield* new ToolFailed({ message: noTimeZoneForBriefMessage });
  }
  const work = makeBriefWork(services, timeZone.value);
  switch (change._tag) {
    case "Read": {
      return {
        label: {},
        approvalSummary: "Show the Brief",
        work: () => work.read.pipe(failing),
      } satisfies SettingTarget;
    }
    case "Off": {
      return {
        label: sameTarget(
          "turn off the Brief",
          spokenChange("stop", "your morning brief", briefNames)
        ),
        approvalSummary: "Turn off the Brief",
        work: (call) => work.turnOff(call).pipe(failing),
      } satisfies SettingTarget;
    }
    case "On": {
      const { rule } = change;
      const time = rule === undefined ? "" : ` ${recurrenceText(rule)}`;
      return {
        label: sameTarget(
          `Brief${time}`,
          spokenChange("set", `your morning brief${time}`, briefNames)
        ),
        approvalSummary: `Send the Brief${time}`,
        work: (call) => work.turnOn(rule, call).pipe(failing),
      } satisfies SettingTarget;
    }
    case "Content": {
      const { content } = change;
      return {
        label: sameTarget(
          "content of the Brief",
          spokenChange("change", "what your morning brief covers", briefNames)
        ),
        approvalSummary:
          content === undefined
            ? "Give the Brief its usual content"
            : `Change the content of the Brief to ${quoted(content)}`,
        work: (call) => work.setContent(content, call).pipe(failing),
      } satisfies SettingTarget;
    }
    case "Extra": {
      const dueAt = yield* extraDueAt(change.at, timeZone.value);
      const time = shortLocalTimeOf(dueAt, timeZone.value);
      return {
        label: sameTarget(
          `extra Brief, ${time}`,
          spokenChange("plan", `one more brief for ${time}`, [
            ...briefNames,
            ...clockNamesOf(time),
          ])
        ),
        approvalSummary: `Send one extra Brief, ${time}`,
        work: (call) => work.setExtra(dueAt, call).pipe(failing),
      } satisfies SettingTarget;
    }
    default: {
      return change satisfies never;
    }
  }
});

const decidingValuesOf = ({
  brief,
  briefRepeat,
  briefContent,
  extraBriefAt,
}: BriefInput) => [
  ...valueArgument("brief", briefFields.brief, brief),
  ...valueArgument("briefRepeat", DailyOrWeeklyRuleSchema, briefRepeat),
  ...textArgument("briefContent", briefContent ?? undefined),
  ...valueArgument("extraBriefAt", ExtraBriefAtSchema, extraBriefAt),
];

export const briefSetting = (
  services: BriefSettingServices,
  input: BriefInput
): Setting => {
  const [change = { _tag: "Read" } as const, ...more] = changesOf(input);
  return {
    reads: change._tag === "Read",
    undoable: change._tag !== "Read",
    decidingValues: Effect.succeed(decidingValuesOf(input)),
    fixKey: change._tag,
    target:
      more.length === 0
        ? targetOf(services, change)
        : Effect.fail(new ToolFailed({ message: severalBriefChangesMessage })),
  };
};
