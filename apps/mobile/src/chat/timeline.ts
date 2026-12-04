import type {
  ApprovalCardEntry,
  ChatEntry,
  ChatMessage,
  TimeSeparator,
  UnreadLine,
} from "./messages";

export type GroupPosition = "single" | "first" | "middle" | "last";

export interface PositionedMessage {
  message: ChatMessage;
  position: GroupPosition;
}

export type TimelineItem =
  | { kind: "time"; separator: TimeSeparator }
  | { kind: "unread"; line: UnreadLine }
  | { kind: "message"; positioned: PositionedMessage }
  | { kind: "approvals"; card: ApprovalCardEntry };

const continuesGroup = (entry: ChatEntry | undefined, message: ChatMessage) =>
  entry?.kind === "message" && entry.sender === message.sender;

const positionOf = (
  previous: ChatEntry | undefined,
  message: ChatMessage,
  next: ChatEntry | undefined
): GroupPosition => {
  const hasPrevious = continuesGroup(previous, message);
  const hasNext = continuesGroup(next, message);
  if (hasPrevious && hasNext) {
    return "middle";
  }
  if (hasPrevious) {
    return "last";
  }
  return hasNext ? "first" : "single";
};

export const buildTimeline = (entries: readonly ChatEntry[]): TimelineItem[] =>
  entries.map((entry, index): TimelineItem => {
    if (entry.kind === "time") {
      return { kind: "time", separator: entry };
    }
    if (entry.kind === "unread") {
      return { kind: "unread", line: entry };
    }
    if (entry.kind === "approvals") {
      return { kind: "approvals", card: entry };
    }
    return {
      kind: "message",
      positioned: {
        message: entry,
        position: positionOf(entries[index - 1], entry, entries[index + 1]),
      },
    };
  });
