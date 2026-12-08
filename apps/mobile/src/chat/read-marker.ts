import type {
  TranscriptCursor,
  TranscriptItem,
} from "@repo/contracts/transcript";

export interface ReadMarker {
  readonly readCursor: TranscriptCursor | undefined;
  readonly unreadAfter: TranscriptCursor | undefined;
  readonly settling: boolean;
}

export const readMarkerOf = (
  readCursor: TranscriptCursor | undefined
): ReadMarker => ({ readCursor, unreadAfter: undefined, settling: false });

const isOwnAppText = (item: TranscriptItem) =>
  item._tag === "OwnerText" && item.channel === "app";

export const isUnreadItem = (
  item: TranscriptItem,
  unreadAfter: TranscriptCursor | undefined
) =>
  unreadAfter !== undefined &&
  item.cursor > unreadAfter &&
  item._tag !== "BillyReaction" &&
  item._tag !== "ApprovalsEdited" &&
  item._tag !== "BillyTextEdited" &&
  !isOwnAppText(item);

export const withChatOpened = (marker: ReadMarker): ReadMarker => ({
  ...marker,
  unreadAfter: marker.readCursor,
  settling: true,
});

export const withChatSeen = (
  marker: ReadMarker,
  newest: TranscriptCursor | undefined
): ReadMarker =>
  newest === undefined ||
  (marker.readCursor !== undefined && newest <= marker.readCursor)
    ? marker
    : { ...marker, readCursor: newest };

export const withSyncSettled = (
  marker: ReadMarker,
  items: readonly TranscriptItem[]
): ReadMarker => {
  if (!marker.settling) {
    return marker;
  }
  const hasUnread = items.some((item) =>
    isUnreadItem(item, marker.unreadAfter)
  );
  return {
    ...marker,
    unreadAfter: hasUnread ? marker.unreadAfter : undefined,
    settling: false,
  };
};

export const withOwnerSent = (marker: ReadMarker): ReadMarker => ({
  ...marker,
  unreadAfter: undefined,
  settling: false,
});
