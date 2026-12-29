import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { schedulesToolName } from "../src/schedule/schedules-tool-names.ts";

export const jobChangeLimit = defaultBehaviorConfig.maxUnaskedChangesPerRun;

export const earlierItems: readonly string[] = Array.from(
  { length: jobChangeLimit },
  (_, index) => `Earlier item ${index + 1}`
);

export const remindersUpToTheLimit = earlierItems.map(
  (text, index) =>
    ({
      callTool: schedulesToolName,
      input: {
        op: "set",
        action: { _tag: "SendText", text },
        localDueTime: `2031-03-${20 + index}T09:00`,
      },
    }) as const
);

export const withoutEarlierItems = (texts: readonly string[]) =>
  texts.filter((text) => !earlierItems.includes(text));
