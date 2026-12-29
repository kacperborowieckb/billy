import { Option, Schema } from "effect";

import type { CallClass } from "../approval/call-class.ts";
import type { ToolResultOfTurn } from "../approval/source-connections.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { filePartsOf } from "../file/file-parts.ts";
import {
  holdsUntrustedContent,
  markUntrustedContent,
  unmarkUntrustedContent,
} from "../notes/note.ts";
import { readApprovedResultToolName } from "./read-approved-result-tool-name.ts";

interface RanCall extends Omit<ToolResultOfTurn, "output"> {
  readonly callClass: CallClass | null | undefined;
  readonly storedResult: string | null | undefined;
}

export interface ApprovedRead {
  readonly callId: string;
  readonly result: Option.Option<ToolResultOfTurn>;
}

export interface ListedRead extends ApprovedRead {
  readonly stepNumber: number;
  readonly summary: string;
}

const decodeStoredResult = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Json)
);

export const approvedReadOf = ({
  callClass,
  storedResult,
  ...call
}: RanCall): ApprovedRead | undefined =>
  callClass === "Read"
    ? {
        callId: call.toolCallId,
        result: decodeStoredResult(storedResult).pipe(
          Option.map((output) => ({ ...call, output }))
        ),
      }
    : undefined;

export const toolResultsOfReads = (
  reads: readonly ApprovedRead[]
): readonly ToolResultOfTurn[] =>
  reads.flatMap(({ result }) => Option.toArray(result));

const plainTextOf = (output: unknown) =>
  JSON.stringify(
    output,
    (_key, value: unknown) =>
      typeof value === "string" ? unmarkUntrustedContent(value) : value,
    2
  );

export const partsOfRead = ({ result }: ApprovedRead): readonly string[] =>
  Option.match(result, {
    onNone: () => [],
    onSome: ({ output }) => {
      const parts = filePartsOf(plainTextOf(output));
      return holdsUntrustedContent(output)
        ? parts.map(markUntrustedContent)
        : parts;
    },
  });

type ReadLimits = Pick<BehaviorConfig, "pageReadMaxCharacters">;

interface ShownRead {
  readonly read: ListedRead;
  readonly parts: readonly string[];
  readonly shownParts: readonly string[];
}

const leadingPartsWithin = (
  parts: readonly string[],
  maxCharacters: number
) => {
  const shown: string[] = [];
  let left = maxCharacters;
  for (const part of parts) {
    if (part.length > left) {
      break;
    }
    shown.push(part);
    left -= part.length;
  }
  return { shown, left };
};

const newestReadsWithin = (
  reads: readonly ListedRead[],
  maxCharacters: number
): readonly ShownRead[] => {
  const shownReads: ShownRead[] = [];
  let charactersLeft = maxCharacters;
  for (const read of reads.toReversed()) {
    const parts = partsOfRead(read);
    const { shown, left } = leadingPartsWithin(parts, charactersLeft);
    charactersLeft = left;
    shownReads.unshift({ read, parts, shownParts: shown });
  }
  return shownReads;
};

const partsLeftOutLine = (partCount: number, shownCount: number) =>
  `Not here: parts ${shownCount + 1} to ${partCount} of ${partCount} of this result. Read the ones that you need with ${readApprovedResultToolName}.`;

const linesOfShownRead = ({
  read: { callId, stepNumber, summary },
  parts,
  shownParts,
}: ShownRead): readonly string[] => {
  const name = `Result ${callId}, step ${stepNumber}: ${summary}:`;
  if (parts.length === 0) {
    return [`${name} it is deleted.`];
  }
  return [
    name,
    ...shownParts,
    ...(shownParts.length === parts.length
      ? []
      : [partsLeftOutLine(parts.length, shownParts.length)]),
  ];
};

export const approvedReadsHeading =
  "Results of the reads that the Owner approved. Use them, and do not ask for the same read again:";

export const approvedReadLinesOf = (
  reads: readonly ListedRead[],
  { pageReadMaxCharacters }: ReadLimits
): readonly string[] =>
  reads.length === 0
    ? []
    : [
        approvedReadsHeading,
        ...newestReadsWithin(reads, pageReadMaxCharacters).flatMap(
          linesOfShownRead
        ),
      ];

export const leavesOutPartsOfReads = (
  reads: readonly ListedRead[],
  { pageReadMaxCharacters }: ReadLimits
) =>
  newestReadsWithin(reads, pageReadMaxCharacters).some(
    ({ parts, shownParts }) => shownParts.length < parts.length
  );
