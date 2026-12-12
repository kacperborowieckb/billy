import {
  TranscriptCursorSchema,
  TranscriptRevisionSchema,
} from "@repo/contracts/transcript";
import { Option, Schema } from "effect";

export const cursorOfFact = (value: string | undefined) =>
  value === undefined
    ? undefined
    : Option.getOrUndefined(
        Schema.decodeUnknownOption(TranscriptCursorSchema)(Number(value))
      );

export const revisionOfFact = (value: string | undefined) =>
  value === undefined
    ? {}
    : Option.match(
        Schema.decodeUnknownOption(TranscriptRevisionSchema)(value),
        {
          onNone: () => ({}),
          onSome: (transcriptRevision) => ({ transcriptRevision }),
        }
      );
