import type {
  ClientMessageId,
  PageFrame,
  PageRead,
  TranscriptCursor,
  TranscriptItem,
} from "@repo/contracts/transcript";

import type { ChatEntry, ChatMessage } from "./messages";

export interface PendingText {
  readonly clientMessageId: ClientMessageId;
  readonly text: string;
  readonly stored: boolean;
}

export interface TranscriptState {
  readonly items: readonly TranscriptItem[];
  readonly pending: readonly PendingText[];
  readonly hasOlder: boolean | undefined;
  readonly readingOlder: boolean;
}

export const emptyTranscript: TranscriptState = {
  items: [],
  pending: [],
  hasOlder: undefined,
  readingOlder: false,
};

const separatorGapMillis = 30 * 60 * 1000;

const mergedItems = (
  current: readonly TranscriptItem[],
  incoming: readonly TranscriptItem[]
) => {
  const byCursor = new Map(current.map((item) => [item.cursor, item]));
  for (const item of incoming) {
    byCursor.set(item.cursor, item);
  }
  return [...byCursor.values()].toSorted(
    (first, second) => first.cursor - second.cursor
  );
};

const storedClientIds = (items: readonly TranscriptItem[]) =>
  new Set(
    items.flatMap((item) =>
      item._tag === "OwnerText" && item.channel === "app"
        ? [item.channelMessageId]
        : []
    )
  );

const withoutShownPending = (
  pending: readonly PendingText[],
  items: readonly TranscriptItem[]
) => {
  const shown = storedClientIds(items);
  return pending.filter(({ clientMessageId }) => !shown.has(clientMessageId));
};

export const withPage = (
  state: TranscriptState,
  page: PageFrame
): TranscriptState => {
  const items = mergedItems(state.items, page.items);
  const isOlderRead = page.read._tag === "ReadBefore";
  const setsOlderEnd =
    isOlderRead ||
    (page.read._tag === "ReadNewest" && state.items.length === 0);
  return {
    items,
    pending: withoutShownPending(state.pending, items),
    hasOlder: setsOlderEnd ? page.hasMore : state.hasOlder,
    readingOlder: isOlderRead ? false : state.readingOlder,
  };
};

export const withPendingText = (
  state: TranscriptState,
  clientMessageId: ClientMessageId,
  text: string
): TranscriptState => ({
  ...state,
  pending: [...state.pending, { clientMessageId, text, stored: false }],
});

export const withTextStored = (
  state: TranscriptState,
  clientMessageId: ClientMessageId
): TranscriptState => ({
  ...state,
  pending: state.pending.map((text) =>
    text.clientMessageId === clientMessageId ? { ...text, stored: true } : text
  ),
});

export const withOlderRead = (state: TranscriptState): TranscriptState => ({
  ...state,
  readingOlder: true,
});

export const withConnectionOpened = (
  state: TranscriptState
): TranscriptState => ({ ...state, readingOlder: false });

export const newestItem = (state: TranscriptState) => state.items.at(-1);

export const syncRead = (state: TranscriptState): PageRead => {
  const newest = newestItem(state);
  return newest === undefined
    ? { _tag: "ReadNewest" }
    : { _tag: "ReadAfter", cursor: newest.cursor };
};

export const olderRead = (state: TranscriptState): PageRead | undefined => {
  const [oldest] = state.items;
  if (oldest === undefined || state.hasOlder !== true || state.readingOlder) {
    return undefined;
  }
  return { _tag: "ReadBefore", cursor: oldest.cursor };
};

export type SyncGate = "idle" | "syncing" | "syncingThenAgain";

export const idleSync: SyncGate = "idle";

export const syncWanted = (gate: SyncGate) =>
  gate === "idle"
    ? { gate: "syncing" as const, sends: true }
    : { gate: "syncingThenAgain" as const, sends: false };

export const syncDone = (gate: SyncGate) =>
  gate === "syncingThenAgain"
    ? { gate: "syncing" as const, sendsAgain: true }
    : { gate: idleSync, sendsAgain: false };

export const isSyncRead = (read: PageRead) => read._tag !== "ReadBefore";

export const answersTyping = (
  page: PageFrame,
  typingAfter: TranscriptCursor | undefined
) =>
  page.items.some(
    (item) =>
      item._tag === "BillyText" &&
      item.channel === "app" &&
      (typingAfter === undefined || item.cursor > typingAfter)
  );

export const followUpRead = (page: PageFrame): PageRead | undefined => {
  const newest = page.items.at(-1);
  return page.read._tag === "ReadAfter" && page.hasMore && newest !== undefined
    ? { _tag: "ReadAfter", cursor: newest.cursor }
    : undefined;
};

const twoDigits = (value: number) => String(value).padStart(2, "0");

const dayStart = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

const dayMillis = 24 * 60 * 60 * 1000;

export const separatorText = (at: Date, now: Date) => {
  const time = `${at.getHours()}:${twoDigits(at.getMinutes())}`;
  const daysAgo = Math.round((dayStart(now) - dayStart(at)) / dayMillis);
  if (daysAgo === 0) {
    return `Today ${time}`;
  }
  if (daysAgo === 1) {
    return `Yesterday ${time}`;
  }
  return `${at.getDate()}.${twoDigits(at.getMonth() + 1)}.${at.getFullYear()} ${time}`;
};

const messageOf = (
  item: Exclude<TranscriptItem, { _tag: "BillyReaction" }>
): ChatMessage => {
  if (item._tag === "BillyOwnerProofLink") {
    return {
      kind: "message",
      id: item.itemId,
      sender: "billy",
      text: item.label,
      ownerProofLink: { label: item.label, edgePath: item.edgePath },
    };
  }
  return {
    kind: "message",
    id: item.itemId,
    sender: item._tag === "OwnerText" ? "you" : "billy",
    text: item.text,
  };
};

export const chatEntriesOf = (
  state: TranscriptState,
  now: Date
): ChatEntry[] => {
  const entries: ChatEntry[] = [];
  let previousAt: number | undefined;
  for (const item of state.items) {
    if (item._tag === "BillyReaction") {
      continue;
    }
    const at = new Date(item.recordedAt);
    if (
      previousAt === undefined ||
      at.getTime() - previousAt >= separatorGapMillis
    ) {
      entries.push({
        kind: "time",
        id: `time-${item.itemId}`,
        text: separatorText(at, now),
      });
    }
    previousAt = at.getTime();
    entries.push(messageOf(item));
  }
  for (const { clientMessageId, text } of state.pending) {
    entries.push({
      kind: "message",
      id: clientMessageId,
      sender: "you",
      text,
      isPending: true,
    });
  }
  return entries;
};
