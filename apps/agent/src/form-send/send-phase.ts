import type { Effect } from "effect";

import type { OpenBrowser } from "../browser-task/browser-task-queue.ts";
import type { OpenPage } from "../browser/open-page.ts";

const doingInPhase = {
  filling_in: "filling in the form",
  sending: "sending the form",
} as const;

export type ShowLive = (browser: OpenBrowser) => Effect.Effect<void>;

export const showPhase = (
  showLive: ShowLive,
  page: OpenPage,
  phase: keyof typeof doingInPhase
) => showLive({ page, doing: () => doingInPhase[phase] });
