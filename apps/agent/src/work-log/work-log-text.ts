import { DateTime, Option } from "effect";

import type { JobTrust } from "../background-job/job-trust.ts";
import { markUntrustedFileText } from "../file/file-text.ts";
import { markUntrustedContent } from "../notes/note.ts";
import { localTimeOf } from "../time/local-time.ts";
import { keyCoveredByTrustOf, trustOfEntries } from "./work-log-entry.ts";
import type { WorkLogEntry } from "./work-log-entry.ts";
import { runOutcomeText } from "./work-log-values.ts";

export interface WorkLogPage {
  readonly text: string;
  readonly entries: readonly WorkLogEntry[];
  readonly olderThan: number | undefined;
  readonly trust: JobTrust;
}

export interface PageShape {
  readonly maxCharacters: number;
  readonly timeZone: Option.Option<DateTime.TimeZone>;
  readonly namesSubject: boolean;
}

export const emptyWorkLogText = "The Work Log has no entry here.";

const costText = (costUsd: number) => `cost ${costUsd.toFixed(4)} USD`;

const newnessText = (isNew: boolean) => (isNew ? "new" : "seen before");

const timeText = (
  recordedAt: string,
  timeZone: Option.Option<DateTime.TimeZone>
) =>
  Option.match(timeZone, {
    onNone: () => recordedAt,
    onSome: (zone) => localTimeOf(DateTime.makeUnsafe(recordedAt), zone),
  });

const lineOf = (
  entry: WorkLogEntry,
  { timeZone, namesSubject }: Pick<PageShape, "timeZone" | "namesSubject">
) => {
  const findingKey = keyCoveredByTrustOf(entry);
  const facts = [
    timeText(entry.recordedAt, timeZone),
    ...(namesSubject ? [`${entry.subject.kind} ${entry.subject.id}`] : []),
    entry.kind,
    ...(entry.outcome === null ? [] : [runOutcomeText[entry.outcome]]),
    ...(entry.isNew === null ? [] : [newnessText(entry.isNew)]),
    ...(entry.costUsd === null ? [] : [costText(entry.costUsd)]),
    ...(entry.isCorrected ? ["corrected by the Owner"] : []),
    ...(findingKey === null ? [] : [`key ${JSON.stringify(findingKey)}`]),
    `id ${entry.entryId}`,
  ].join(", ");
  return entry.text === null ? `- ${facts}` : `- ${facts}: ${entry.text}`;
};

const isOwnerText = ({ trust }: WorkLogEntry) => trust.trustLevel === "owner";

const textOf = (
  entries: readonly WorkLogEntry[],
  shape: Pick<PageShape, "timeZone" | "namesSubject">
) => {
  const linesOf = (kept: readonly WorkLogEntry[]) =>
    kept.map((entry) => lineOf(entry, shape)).join("\n");
  const trusted = entries.filter(isOwnerText);
  const untrusted = entries.filter((entry) => !isOwnerText(entry));
  const mark = untrusted.some(({ trust }) => trust.gotUntrustedFileText)
    ? markUntrustedFileText
    : markUntrustedContent;
  return [
    ...(trusted.length === 0 ? [] : [linesOf(trusted)]),
    ...(untrusted.length === 0 ? [] : [mark(linesOf(untrusted))]),
  ].join("\n");
};

export const pageOfNewest = (
  newestFirst: readonly WorkLogEntry[],
  shape: PageShape
): WorkLogPage => {
  let shown: readonly WorkLogEntry[] = [];
  let text = emptyWorkLogText;
  for (const entry of newestFirst) {
    const more = [...shown, entry];
    const longer = textOf(more, shape);
    if (longer.length > shape.maxCharacters) {
      break;
    }
    shown = more;
    text = longer;
  }
  return {
    text,
    entries: shown,
    olderThan:
      shown.length < newestFirst.length ? shown.at(-1)?.sequence : undefined,
    trust: trustOfEntries(shown),
  };
};
