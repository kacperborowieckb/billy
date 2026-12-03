import type { ServiceName } from "./service-icons";

export type Sender = "billy" | "you";

export type SetKind =
  | "reminder"
  | "note"
  | "schedule"
  | "connection"
  | "sent"
  | "forget";

export interface SetAction {
  label: string;
  outcome: string;
  isPrimary?: boolean;
  canUndo?: boolean;
}

export interface SetItem {
  kind: SetKind;
  service?: ServiceName;
  detail: string;
  canUndo?: boolean;
  actions?: readonly SetAction[];
}

export type Attachment =
  | { kind: "photo"; uri: string; width: number; height: number }
  | { kind: "file"; name: string; sizeBytes?: number }
  | { kind: "voice"; uri: string; durationSeconds: number };

export type RichKind =
  | "brief"
  | "proposal"
  | "openLoops"
  | "receipt"
  | "memory"
  | "proactivity";

export interface ChatMessage {
  kind: "message";
  id: string;
  sender: Sender;
  text: string;
  setItem?: SetItem;
  attachment?: Attachment;
  rich?: RichKind;
}

export interface TimeSeparator {
  kind: "time";
  id: string;
  text: string;
}

export type ChatEntry = ChatMessage | TimeSeparator;

const billy = (
  id: string,
  text: string,
  extra: Partial<Pick<ChatMessage, "setItem" | "rich">> = {}
): ChatMessage => ({ kind: "message", id, sender: "billy", text, ...extra });

const you = (id: string, text: string): ChatMessage => ({
  kind: "message",
  id,
  sender: "you",
  text,
});

export const sampleConversation: readonly ChatEntry[] = [
  { kind: "time", id: "t1", text: "Yesterday 18:40" },
  you("1", "What do I have tomorrow?"),
  billy(
    "2",
    "Tomorrow you have the dentist at 10:30 and lunch with Anna at 13:00. The afternoon is free."
  ),
  you("3", "Plan my Friday evening: call Mum at 6 and save Anna's address"),
  billy("4", "All set. Here is what I did:", { rich: "receipt" }),
  you("5", "Thanks"),
  { kind: "time", id: "t2", text: "Today 8:00" },
  billy("6", "Good morning. Here is your day:", { rich: "brief" }),
  you("7", "Can you add the dentist to my Notion list too?"),
  billy("8", 'Added "Dentist, 10:30" to your Notion list.', {
    setItem: {
      kind: "connection",
      service: "notion",
      detail: "Notion",
      canUndo: true,
    },
  }),
];
