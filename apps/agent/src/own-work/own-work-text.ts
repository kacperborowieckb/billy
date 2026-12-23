import type { OwnWorkMode } from "./own-work-state.ts";

export const pauseCommand = "/pause";

export const resumeCommand = "/resume";

export const ownWorkPauseMeaning =
  "A pause holds the Brief, Check-ins, coaching, follow-ups, Scheduled Tasks, watches, Stored Scripts, the Night Review, and all work for goals. It does not hold replies, Reminders, or a Background Job that the Owner asked for in the chat. A run that falls due in the pause is skipped and not made up for later. A run that already started goes on after the pause.";

const ownWorkLines = {
  paused: `My own work is paused. I start nothing by myself: no Brief, check-ins, Scheduled Tasks, watches, or work for your goals. What falls due in the pause is skipped. I still answer you, your Reminders still come, and work that you asked for here goes on. To start my own work again, tap Resume or send ${resumeCommand}.`,
  on: `My own work is on. What was due in the pause is skipped, and each thing goes on at its next time. To stop it all again, tap Pause or send ${pauseCommand}.`,
} as const satisfies Record<OwnWorkMode, string>;

export const ownWorkLineOf = (mode: OwnWorkMode) => ownWorkLines[mode];
