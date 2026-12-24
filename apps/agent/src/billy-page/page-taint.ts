import { markedForModel } from "../code-mode/script-taint.ts";
import type { RunTaint } from "../code-mode/script-taint.ts";
import { trustLevelOfParts } from "../notes/note.ts";

export const taintOfParts = (parts: readonly RunTaint[]): RunTaint => ({
  trustLevel: trustLevelOfParts(parts),
  readUntrustedFileText: parts.some(
    ({ readUntrustedFileText }) => readUntrustedFileText
  ),
});

export const textForModel = (text: string, taint: RunTaint) =>
  taint.trustLevel === "untrusted" ? markedForModel(text, taint) : text;

export const recordIdsOfParts = (
  parts: readonly { readonly recordIds: readonly string[] }[]
) => [...new Set(parts.flatMap(({ recordIds }) => recordIds))];
