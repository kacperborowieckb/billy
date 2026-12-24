import { Effect } from "effect";

import type {
  ApprovalMessageEdit,
  ApprovalPressAnswer,
  Channel,
  OutgoingApprovalMessage,
  OutgoingDocument,
  OutgoingFile,
  OutgoingMessage,
  OutgoingOwnerProofLink,
  OutgoingPageCard,
  OutgoingPicture,
  OutgoingReaction,
} from "../src/channels/channel.ts";

interface FakeAppState {
  nextMessageId: number;
  sent: (OutgoingMessage | OutgoingApprovalMessage)[];
  edits: ApprovalMessageEdit[];
  pressAnswers: ApprovalPressAnswer[];
  documents: OutgoingDocument[];
  files: OutgoingFile[];
  pictures: OutgoingPicture[];
  pageCards: OutgoingPageCard[];
  ownerProofLinks: OutgoingOwnerProofLink[];
  reactions: OutgoingReaction[];
  typing: string[];
  usesMobileChannel: boolean;
}

const freshState = (): FakeAppState => ({
  nextMessageId: 9001,
  sent: [],
  edits: [],
  pressAnswers: [],
  documents: [],
  files: [],
  pictures: [],
  pageCards: [],
  ownerProofLinks: [],
  reactions: [],
  typing: [],
  usesMobileChannel: false,
});

const state = freshState();

const confirmed = () => {
  const channelMessageId = String(state.nextMessageId);
  state.nextMessageId += 1;
  return { _tag: "Confirmed", channelMessageId } as const;
};

export const fakeApp = {
  get sent(): readonly (OutgoingMessage | OutgoingApprovalMessage)[] {
    return state.sent;
  },
  get edits(): readonly ApprovalMessageEdit[] {
    return state.edits;
  },
  get pressAnswers(): readonly ApprovalPressAnswer[] {
    return state.pressAnswers;
  },
  get pageCards(): readonly OutgoingPageCard[] {
    return state.pageCards;
  },
  get files(): readonly OutgoingFile[] {
    return state.files;
  },
  get typing(): readonly string[] {
    return state.typing;
  },
  get usesMobileChannel(): boolean {
    return state.usesMobileChannel;
  },
  useMobileChannel: () => {
    state.usesMobileChannel = true;
  },
  reset: () => {
    Object.assign(state, freshState());
  },
};

export const fakeAppChannel: Channel["Service"] = {
  name: "app",
  send: (message) =>
    Effect.sync(() => {
      state.sent.push(message);
      return confirmed();
    }),
  sendWithApprovals: (message) =>
    Effect.sync(() => {
      state.sent.push(message);
      const delivery = confirmed();
      return {
        ...delivery,
        approvalMessages: message.approvals.map(({ pendingApprovalId }) => ({
          pendingApprovalId,
          channelMessageId: delivery.channelMessageId,
        })),
      };
    }),
  editUndoMessage: ({ channelMessageId }) =>
    Effect.succeed({ _tag: "Confirmed", channelMessageId }),
  editApprovalMessage: (edit) =>
    Effect.sync(() => {
      state.edits.push(edit);
      return {
        _tag: "Confirmed",
        channelMessageId: edit.channelMessageId,
      } as const;
    }),
  showLineSelection: ({ channelMessageId }) =>
    Effect.succeed({ _tag: "Confirmed", channelMessageId } as const),
  sendDocument: (document) =>
    Effect.sync(() => {
      state.documents.push(document);
      return confirmed();
    }),
  sendFile: (file) =>
    Effect.sync(() => {
      state.files.push(file);
      return confirmed();
    }),
  sendPicture: (picture) =>
    Effect.sync(() => {
      state.pictures.push(picture);
      return confirmed();
    }),
  sendAlbum: (album) =>
    Effect.sync(() => {
      state.pictures.push(...album);
      return confirmed();
    }),
  sendPageCard: (card) =>
    Effect.sync(() => {
      state.pageCards.push(card);
      return confirmed();
    }),
  sendOwnerProofLink: (link) =>
    Effect.sync(() => {
      state.ownerProofLinks.push(link);
      return confirmed();
    }),
  showsOwnerProofLinks: true,
  answerPress: (answer) =>
    Effect.sync(() => {
      state.pressAnswers.push(answer);
    }),
  react: (reaction) =>
    Effect.sync(() => {
      state.reactions.push(reaction);
      return {
        _tag: "Confirmed",
        channelMessageId: reaction.channelMessageId,
      } as const;
    }),
  allowedReaction: (emoji) => emoji,
  reactionChoices: ["👍"],
  showTyping: (conversationId) =>
    Effect.sync(() => {
      state.typing.push(conversationId);
    }),
};
