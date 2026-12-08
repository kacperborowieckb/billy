import { quoted } from "./approval-summary.ts";

export const removedChoiceNoticeOf = (name: string, reason: string) =>
  `The button ${quoted(name)} is not offered. ${reason}`;
