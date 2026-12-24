import type { OwnerProofEdgePath } from "@repo/contracts/owner-proof";
import type {
  ShownApproval,
  ShownFile,
  ShownUndoButton,
} from "@repo/contracts/transcript";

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
  | { kind: "file"; name: string; sizeBytes?: number; documentItemId?: string }
  | { kind: "voice"; uri: string; durationSeconds: number }
  | { kind: "kept"; fileKind: ShownFile["kind"]; name: string };

export type RichKind =
  | "brief"
  | "proposal"
  | "openLoops"
  | "receipt"
  | "memory"
  | "proactivity";

export interface OwnerProofLink {
  label: string;
  edgePath: OwnerProofEdgePath;
}

export interface MessageQuote {
  sender: Sender;
  text: string;
}

export interface ReplyTarget {
  channelMessageId: string;
  quote: MessageQuote;
}

export interface PageCard {
  pageId: string;
  pictureItemId?: string;
}

export interface ChatMessage {
  kind: "message";
  id: string;
  sender: Sender;
  text: string;
  setItem?: SetItem;
  attachment?: Attachment;
  rich?: RichKind;
  ownerProofLink?: OwnerProofLink;
  pageCard?: PageCard;
  isPending?: boolean;
  quote?: MessageQuote;
  reaction?: string;
  replyTarget?: ReplyTarget;
  undoButtons?: readonly ShownUndoButton[];
}

export interface TimeSeparator {
  kind: "time";
  id: string;
  text: string;
}

export interface UnreadLine {
  kind: "unread";
  id: string;
}

export interface ApprovalCardEntry {
  kind: "approvals";
  id: string;
  approvals: readonly ShownApproval[];
}

export type ChatEntry =
  | ChatMessage
  | TimeSeparator
  | UnreadLine
  | ApprovalCardEntry;
