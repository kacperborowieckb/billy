import { countOf } from "../approval/approval-summary.ts";
import { manifestToolWords } from "./script-manifest.ts";
import type { ScriptManifest } from "./script-manifest.ts";

export const manifestLinesOf = (manifest: ScriptManifest) => [
  "It may ask for these changes, and only inside these limits:",
  ...manifest.map((tool) => `- ${manifestToolWords(tool)}`),
];

export const authorityLines = [
  "Each change still asks you with a card, unless you allowed it without asking, or it can be undone; then you get a line with an Undo button.",
  "Code runs the same Script each time, with no AI model, and refuses any other change.",
];

export const changeCountText = (count: number) =>
  countOf(count, "change", "changes");
