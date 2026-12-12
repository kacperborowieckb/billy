import type {
  TranscriptItem,
  TranscriptRevision,
} from "@repo/contracts/transcript";

import type { PendingMessage } from "./pending-messages";
import type { TranscriptState } from "./transcript-state.ts";

export interface CachedTranscript {
  readonly items: readonly TranscriptItem[];
  readonly pending: readonly PendingMessage[];
  readonly reachedStart: boolean;
  readonly earlierMessagesInTelegram: boolean;
  readonly transcriptRevision?: TranscriptRevision;
}

const olderStateOf = ({ items, reachedStart }: CachedTranscript) => {
  if (reachedStart) {
    return false;
  }
  return items.length > 0 ? true : undefined;
};

export const transcriptOfCache = (
  cache: CachedTranscript
): TranscriptState => ({
  items: cache.items,
  pending: cache.pending,
  hasOlder: olderStateOf(cache),
  readingOlder: false,
  earlierMessagesInTelegram: cache.earlierMessagesInTelegram,
  ...(cache.transcriptRevision === undefined
    ? {}
    : { transcriptRevision: cache.transcriptRevision }),
});

export const startCursorOf = (state: TranscriptState) =>
  state.hasOlder === false ? state.items[0]?.cursor : undefined;
