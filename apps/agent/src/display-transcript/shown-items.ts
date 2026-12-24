import type { OwnerProofEdgePath } from "@repo/contracts/owner-proof";
import type { ShownUndoButton } from "@repo/contracts/transcript";

export interface ShownOwnerProofLink {
  readonly label: string;
  readonly edgePath: OwnerProofEdgePath;
  readonly channelMessageId?: string;
}

export interface BillyTextPlace {
  readonly channelMessageId?: string;
  readonly repliedToChannelMessageId?: string | undefined;
  readonly undoButtons?: readonly ShownUndoButton[] | undefined;
  readonly pageId?: string | undefined;
}

export interface ShownPageCard {
  readonly pageId: string;
  readonly text: string;
  readonly picture: ShownPicture | undefined;
}

export interface ShownText {
  readonly text: string;
  readonly undoButtons?: readonly ShownUndoButton[] | undefined;
}

export interface ShownFile {
  readonly fileId: string;
  readonly filename: string;
}

export interface ShownPicture {
  readonly fileId: string;
  readonly name: string;
  readonly caption: string;
}
