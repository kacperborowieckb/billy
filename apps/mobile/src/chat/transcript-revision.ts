import type { PageFrame, TranscriptRevision } from "@repo/contracts/transcript";

import type { TranscriptState } from "./transcript-state.ts";

export const withTranscriptRevision = (
  state: TranscriptState,
  revision: TranscriptRevision | undefined
): TranscriptState =>
  revision === undefined || revision === state.transcriptRevision
    ? state
    : {
        ...state,
        items: [],
        hasOlder: undefined,
        readingOlder: false,
        transcriptRevision: revision,
      };

export const replacedRevisionOf = (
  before: TranscriptState,
  after: TranscriptState
) =>
  after.transcriptRevision !== undefined &&
  after.transcriptRevision !== before.transcriptRevision
    ? after.transcriptRevision
    : undefined;

export const isPageOfReplacedTranscript = (
  state: TranscriptState,
  page: PageFrame
) => page.read._tag !== "ReadNewest" && state.items.length === 0;
