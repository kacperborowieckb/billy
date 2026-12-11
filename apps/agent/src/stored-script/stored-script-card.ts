import { Effect } from "effect";

import { countOf } from "../approval/approval-summary.ts";
import type { CodeCard } from "../approval/approval-summary.ts";
import type { McpCatalog } from "../mcp/mcp-catalog.ts";
import type { Routines } from "../routine/routines.ts";
import { recurrenceText } from "../time/local-time-text.ts";
import { watchedServiceOf } from "../trigger/trigger-card.ts";
import { serviceReadOf } from "../trigger/trigger-read.ts";
import {
  readLinesOf,
  recordsReadText,
  serviceReadText,
} from "../trigger/trigger-text.ts";
import { manifestToolWords, manifestWords } from "./script-manifest.ts";
import {
  lookForStoredScriptToolName,
  startStoredScriptToolName,
} from "./stored-script-values.ts";
import type { StoredScript } from "./stored-scripts.ts";

export interface StoredScriptCardServices {
  readonly catalog: McpCatalog;
  readonly routines: Pick<Routines["Service"], "list">;
}

export type CardedStoredScript =
  | { readonly kind: "set_up"; readonly next: StoredScript }
  | {
      readonly kind: "change";
      readonly current: StoredScript;
      readonly next: StoredScript;
    }
  | { readonly kind: "resume"; readonly current: StoredScript };

interface ShownRead {
  readonly text: string;
  readonly lines: readonly string[];
}

const noReadText = "nothing";

const trackerNamesOf = Effect.fnUntraced(function* trackerNamesOf(
  { routines }: StoredScriptCardServices,
  { sources }: Pick<StoredScript, "sources">
) {
  const listed = yield* routines.list;
  const names = new Map(
    listed.flatMap(({ trackers }) =>
      trackers.map(({ trackerId, name }) => [trackerId, name] as const)
    )
  );
  return (sources.trackerIds ?? []).map((id) => names.get(id) ?? id);
});

const shownReadOf = Effect.fnUntraced(function* shownReadOf(
  services: StoredScriptCardServices,
  script: Pick<StoredScript, "sources" | "read">
) {
  const read = serviceReadOf(script.read);
  if (read !== undefined) {
    const service = watchedServiceOf(services.catalog, read.connection);
    return {
      text: serviceReadText(read, service),
      lines: [`Billy reads from ${service.name}:`, ...readLinesOf(read)],
    } satisfies ShownRead;
  }
  const text =
    recordsReadText(script, yield* trackerNamesOf(services, script)) ||
    noReadText;
  return { text, lines: [`Billy reads: ${text}.`] } satisfies ShownRead;
});

const manifestLinesOf = ({ manifest }: Pick<StoredScript, "manifest">) => [
  "It may ask for these changes, and only inside these limits:",
  ...manifest.map((tool) => `- ${manifestToolWords(tool)}`),
];

const authorityLines = [
  "Each change still asks you with a card, unless you allowed it without asking, or it can be undone; then you get a line with an Undo button.",
  "Code runs the same Script each time, with no AI model, and refuses any other change.",
];

const questionOf = (
  script: Pick<StoredScript, "rhythm" | "manifest">,
  read: ShownRead
) =>
  `${recurrenceText(script.rhythm)}: read ${read.text}, then change ${manifestWords(script.manifest)}`;

const dryRunLineOf = ({ dryRunIntents }: Pick<StoredScript, "dryRunIntents">) =>
  `On your data now, it would ask for ${countOf(dryRunIntents, "change", "changes")}.`;

const startedByCodeTool = (
  card: CodeCard,
  next: StoredScript,
  replaces: number
): CodeCard => ({
  ...card,
  runs: {
    toolName: next.awaitsLook
      ? lookForStoredScriptToolName
      : startStoredScriptToolName,
    input: {
      storedScriptId: next.storedScriptId,
      version: next.version,
      replaces,
    },
  },
});

const changedLineOf = (name: string, before: string, after: string) =>
  before === after ? [] : [`- ${name}: was ${before}, now ${after}.`];

const lookCardOf = (read: ShownRead, isChange: boolean): CodeCard => ({
  line: `Look at your data now, to ${isChange ? "change" : "set up"} a Stored Script?`,
  details: [
    "Nothing is read before your tap.",
    ...read.lines,
    "Then you get a card with what the Script would do. Nothing runs on a schedule before you tap Start on it.",
  ].join("\n"),
  answerLabels: { approve: "Look", reject: "No" },
});

const setUpCardOf = (next: StoredScript, read: ShownRead): CodeCard => ({
  line: `Run a Stored Script ${questionOf(next, read)}?`,
  details: [
    "Nothing runs before your tap.",
    ...read.lines,
    ...manifestLinesOf(next),
    `It runs ${recurrenceText(next.rhythm)}.`,
    dryRunLineOf(next),
    ...authorityLines,
  ].join("\n"),
  answerLabels: { approve: "Start", reject: "No" },
});

const changeCardOf = (
  { current, next }: { current: StoredScript; next: StoredScript },
  reads: { current: ShownRead; next: ShownRead }
): CodeCard => ({
  line: `Change a Stored Script to: ${questionOf(next, reads.next)}?`,
  details: [
    current.state === "active"
      ? "The Stored Script goes on as it is until your tap."
      : "The Stored Script does not run now. It runs again with the change on your tap.",
    "What changes:",
    ...changedLineOf(
      "Runs",
      recurrenceText(current.rhythm),
      recurrenceText(next.rhythm)
    ),
    ...changedLineOf("Reads", reads.current.text, reads.next.text),
    ...changedLineOf(
      "Changes",
      manifestWords(current.manifest),
      manifestWords(next.manifest)
    ),
    ...(current.script === next.script ? [] : ["- The Script itself is new."]),
    ...reads.next.lines,
    ...manifestLinesOf(next),
    dryRunLineOf(next),
    ...authorityLines,
  ].join("\n"),
  answerLabels: { approve: "Change", reject: "No" },
});

const resumeCardOf = (current: StoredScript, read: ShownRead): CodeCard => ({
  line: `Resume the Stored Script ${questionOf(current, read)}?`,
  details: [
    "Nothing runs before your tap.",
    ...read.lines,
    ...manifestLinesOf(current),
    `It runs ${recurrenceText(current.rhythm)}.`,
    ...authorityLines,
  ].join("\n"),
  answerLabels: { approve: "Resume", reject: "No" },
});

export const storedScriptCardOf = Effect.fnUntraced(
  function* storedScriptCardOf(
    services: StoredScriptCardServices,
    carded: CardedStoredScript
  ) {
    if (carded.kind === "resume") {
      return resumeCardOf(
        carded.current,
        yield* shownReadOf(services, carded.current)
      );
    }
    const { next } = carded;
    const nextRead = yield* shownReadOf(services, next);
    const replaces =
      carded.kind === "change" ? carded.current.version : next.version;
    if (next.awaitsLook) {
      return startedByCodeTool(
        lookCardOf(nextRead, carded.kind === "change"),
        next,
        replaces
      );
    }
    if (carded.kind === "set_up") {
      return startedByCodeTool(setUpCardOf(next, nextRead), next, replaces);
    }
    return startedByCodeTool(
      changeCardOf(
        { current: carded.current, next },
        {
          current: yield* shownReadOf(services, carded.current),
          next: nextRead,
        }
      ),
      next,
      replaces
    );
  }
);

export const storedScriptSummaryOf = (
  script: Pick<StoredScript, "label" | "rhythm">
) => `Stored Script "${script.label}", ${recurrenceText(script.rhythm)}`;
