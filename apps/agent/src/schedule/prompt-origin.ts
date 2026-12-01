import type { TrustLevel } from "../notes/note.ts";
import { briefPrompt } from "./brief-prompt.ts";
import { fixedFollowUpPrompt } from "./fixed-follow-up-prompt.ts";
import type { Schedule } from "./schedule.ts";

type PromptWriting = Pick<Schedule, "setBy" | "action" | "openLoopIds">;

const isWrittenByCode = ({ action, openLoopIds }: PromptWriting) =>
  action._tag === "RunPrompt" &&
  (action.prompt === briefPrompt ||
    action.prompt === fixedFollowUpPrompt(openLoopIds));

export const promptOriginOf = (
  writing: PromptWriting
): Schedule["promptOrigin"] => {
  if (writing.setBy === "owner") {
    return "owner_asked";
  }
  return isWrittenByCode(writing) ? "code" : "model_text";
};

export const trustLevelOfPrompts = (
  schedules: readonly Pick<Schedule, "action" | "promptOrigin">[]
): TrustLevel =>
  schedules.some(
    ({ action, promptOrigin }) =>
      action._tag === "RunPrompt" && promptOrigin === "model_text"
  )
    ? "untrusted"
    : "owner";
