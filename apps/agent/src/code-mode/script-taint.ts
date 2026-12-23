import { markUntrustedFileText } from "../file/file-text.ts";
import { markUntrustedContent } from "../notes/note.ts";
import type { TrustLevel } from "../notes/note.ts";
import type { ScriptReading } from "./script-reads.ts";
import type { FrozenSources } from "./script-sources.ts";

export interface RunTaint {
  readonly trustLevel: TrustLevel;
  readonly readUntrustedFileText: boolean;
}

export const markedForModel = (text: string, taint: RunTaint) =>
  taint.readUntrustedFileText
    ? markUntrustedFileText(text)
    : markUntrustedContent(text);

export const forModelOf = <A>(value: A, taint: RunTaint) =>
  taint.trustLevel === "untrusted"
    ? markedForModel(JSON.stringify(value), taint)
    : value;

export const taintOf = (
  frozen: FrozenSources,
  reading: ScriptReading | undefined
): RunTaint => ({
  trustLevel:
    frozen.trustLevel === "untrusted" || reading?.readOutsideText() === true
      ? "untrusted"
      : frozen.trustLevel,
  readUntrustedFileText: frozen.readUntrustedFileText,
});

export const recordsReadOf = ({ rowIds, trustLevel }: FrozenSources) => ({
  trackerIds: rowIds.trackers,
  ...(trustLevel === "untrusted" ? { readStoredOutsideText: true } : {}),
});
