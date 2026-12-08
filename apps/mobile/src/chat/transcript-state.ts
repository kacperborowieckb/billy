import type { ConnectedFrame } from "@repo/contracts/device-socket";
import type {
  ClientMessageId,
  PageFrame,
  PageRead,
  RepliedTo,
  SendTextFrame,
  TranscriptCursor,
  TranscriptItem,
} from "@repo/contracts/transcript";

import type {
  ChatEntry,
  ChatMessage,
  MessageQuote,
  ReplyTarget,
} from "./messages";
import { isUnreadItem } from "./read-marker.ts";
import {
  editedApprovalsOf,
  editedTextsOf,
  withTextEdit,
} from "./transcript-edits.ts";

export interface PendingText {
  readonly clientMessageId: ClientMessageId;
  readonly text: string;
  readonly stored: boolean;
  readonly replyTarget?: ReplyTarget;
}

export interface TranscriptState {
  readonly items: readonly TranscriptItem[];
  readonly pending: readonly PendingText[];
  readonly hasOlder: boolean | undefined;
  readonly readingOlder: boolean;
  readonly earlierMessagesInTelegram: boolean;
}

export const emptyTranscript: TranscriptState = {
  items: [],
  pending: [],
  hasOlder: undefined,
  readingOlder: false,
  earlierMessagesInTelegram: true,
};

export interface CachedTranscript {
  readonly items: readonly TranscriptItem[];
  readonly pending: readonly PendingText[];
  readonly reachedStart: boolean;
  readonly earlierMessagesInTelegram: boolean;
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
});

export const startCursorOf = (state: TranscriptState) =>
  state.hasOlder === false ? state.items[0]?.cursor : undefined;

const separatorGapMillis = 30 * 60 * 1000;

const mergedItems = (
  current: readonly TranscriptItem[],
  incoming: readonly TranscriptItem[]
) => {
  const byCursor = new Map(current.map((item) => [item.cursor, item]));
  for (const item of incoming) {
    byCursor.set(item.cursor, item);
  }
  return [...byCursor.values()].sort(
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
    ...state,
    items,
    pending: withoutShownPending(state.pending, items),
    hasOlder: setsOlderEnd ? page.hasMore : state.hasOlder,
    readingOlder: isOlderRead ? false : state.readingOlder,
  };
};

export type NewPendingText = Omit<PendingText, "stored">;

export const samePending = (
  first: readonly PendingText[],
  second: readonly PendingText[]
) =>
  first.length === second.length &&
  first.every(
    (text, index) =>
      text.clientMessageId === second[index]?.clientMessageId &&
      text.stored === second[index]?.stored
  );

export const withPendingText = (
  state: TranscriptState,
  pendingText: NewPendingText
): TranscriptState => ({
  ...state,
  pending: [...state.pending, { ...pendingText, stored: false }],
});

export const sendTextFrameOf = ({
  clientMessageId,
  text,
  replyTarget,
}: NewPendingText): SendTextFrame => ({
  _tag: "SendText",
  clientMessageId,
  text,
  ...(replyTarget === undefined
    ? {}
    : { repliedToChannelMessageId: replyTarget.channelMessageId }),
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
  state: TranscriptState,
  connected: ConnectedFrame
): TranscriptState => ({
  ...state,
  readingOlder: false,
  earlierMessagesInTelegram:
    connected.earlierMessagesInTelegram ??
    emptyTranscript.earlierMessagesInTelegram,
});

export const newestItem = (state: TranscriptState) => state.items.at(-1);

export const unsentTexts = (state: TranscriptState): SendTextFrame[] =>
  state.pending.filter(({ stored }) => !stored).map(sendTextFrameOf);

export type BillyTextItem = Extract<TranscriptItem, { _tag: "BillyText" }>;

export const newBillyTexts = (
  state: TranscriptState,
  page: PageFrame
): BillyTextItem[] => {
  const newest = newestItem(state);
  if (newest === undefined || page.read._tag === "ReadBefore") {
    return [];
  }
  return page.items.filter(
    (item): item is BillyTextItem =>
      item._tag === "BillyText" && item.cursor > newest.cursor
  );
};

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

type ShownItem = Exclude<
  TranscriptItem,
  {
    _tag:
      | "BillyReaction"
      | "BillyApprovals"
      | "ApprovalsEdited"
      | "BillyTextEdited";
  }
>;

export const earlierMessageText = "Earlier message";

const reactionKeyOf = (channel: string, channelMessageId: string) =>
  JSON.stringify([channel, channelMessageId]);

const reactionsOf = (items: readonly TranscriptItem[]) =>
  new Map(
    items.flatMap((item) =>
      item._tag === "BillyReaction"
        ? [
            [
              reactionKeyOf(item.channel, item.reactsToChannelMessageId),
              item.emoji,
            ] as const,
          ]
        : []
    )
  );

const quoteOf = ({ quoted }: RepliedTo): MessageQuote =>
  quoted === undefined
    ? { sender: "billy", text: earlierMessageText }
    : {
        sender: quoted.from === "Owner" ? "you" : "billy",
        text: quoted.excerpt,
      };

const shownTextOf = (item: ShownItem) => {
  switch (item._tag) {
    case "BillyDocument": {
      return item.filename;
    }
    case "BillyOwnerProofLink": {
      return item.label;
    }
    default: {
      return item.text;
    }
  }
};

const replyTargetOf = (item: ShownItem): ReplyTarget | undefined =>
  item.channel === "app"
    ? {
        channelMessageId: item.channelMessageId,
        quote: {
          sender: item._tag === "OwnerText" ? "you" : "billy",
          text: shownTextOf(item),
        },
      }
    : undefined;

type MessageContent = Pick<
  ChatMessage,
  "text" | "attachment" | "ownerProofLink" | "quote"
>;

const contentOf = (item: ShownItem): MessageContent => {
  switch (item._tag) {
    case "BillyDocument": {
      return {
        text: "",
        attachment: {
          kind: "file",
          name: item.filename,
          documentItemId: item.itemId,
        },
      };
    }
    case "BillyOwnerProofLink": {
      return {
        text: item.label,
        ownerProofLink: { label: item.label, edgePath: item.edgePath },
      };
    }
    default: {
      return item.repliedTo === undefined
        ? { text: item.text }
        : { text: item.text, quote: quoteOf(item.repliedTo) };
    }
  }
};

const messageOf = (
  item: ShownItem,
  reaction: string | undefined
): ChatMessage => {
  const replyTarget = replyTargetOf(item);
  return {
    kind: "message",
    id: item.itemId,
    sender: item._tag === "OwnerText" ? "you" : "billy",
    ...contentOf(item),
    ...(item._tag === "BillyText" && item.undoButtons !== undefined
      ? { undoButtons: item.undoButtons }
      : {}),
    ...(reaction === undefined ? {} : { reaction }),
    ...(replyTarget === undefined ? {} : { replyTarget }),
  };
};

export const chatEntriesOf = (
  state: TranscriptState,
  now: Date,
  unreadAfter?: TranscriptCursor
): ChatEntry[] => {
  const entries: ChatEntry[] = [];
  const reactions = reactionsOf(state.items);
  const editedApprovals = editedApprovalsOf(state.items);
  const editedTexts = editedTextsOf(state.items);
  let previousAt: number | undefined;
  let unreadShown = false;
  for (const item of state.items) {
    if (
      item._tag === "BillyReaction" ||
      item._tag === "ApprovalsEdited" ||
      item._tag === "BillyTextEdited"
    ) {
      continue;
    }
    if (!unreadShown && isUnreadItem(item, unreadAfter)) {
      unreadShown = true;
      entries.push({ kind: "unread", id: `unread-${item.itemId}` });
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
    entries.push(
      item._tag === "BillyApprovals"
        ? {
            kind: "approvals",
            id: item.itemId,
            approvals: editedApprovals.get(item.itemId) ?? item.approvals,
          }
        : messageOf(
            withTextEdit(item, editedTexts.get(item.itemId)),
            reactions.get(reactionKeyOf(item.channel, item.channelMessageId))
          )
    );
  }
  for (const { clientMessageId, text, replyTarget } of state.pending) {
    entries.push({
      kind: "message",
      id: clientMessageId,
      sender: "you",
      text,
      isPending: true,
      ...(replyTarget === undefined ? {} : { quote: replyTarget.quote }),
    });
  }
  return entries;
};
