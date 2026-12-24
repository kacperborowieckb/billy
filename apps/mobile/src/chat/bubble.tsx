import * as Haptics from "expo-haptics";
import { Pressable, Text, View } from "react-native";
import type { PressableProps } from "react-native";

import { tokens, useColors } from "../theme/theme";
import { AttachmentView } from "./attachment-view";
import { Avatar } from "./avatar";
import { MessageQuoteView, senderNameOf } from "./message-quote";
import type { ChatMessage, ReplyTarget } from "./messages";
import {
  bubblePaddingVertical,
  messageLineHeight,
  screenEdgeInset,
  singleLineBubbleHeight,
} from "./metrics";
import { OwnerProofLinkButton } from "./owner-proof-link-button";
import type { OpenOwnerProofLink } from "./owner-proof-link-button";
import { OpenPageButton, PagePicture } from "./page-card";
import type { PageCardHandlers } from "./page-card";
import { ReactionBadge, reactionBadgeSpace } from "./reaction-badge";
import { RichCard } from "./rich-card";
import { SetCardButtons, SetCardFooter } from "./set-card";
import type { PositionedMessage } from "./timeline";
import { UndoButtons } from "./undo-buttons";
import type { UndoHandlers } from "./undo-buttons";
import { useSetItemOutcome } from "./use-set-item-outcome";

const bodyText = tokens.text.body;
const large = tokens.radius["radius-lg"];
const tail = tokens.radius["radius-tail"];
const pendingOpacity = 0.6;

const cornersOf = (
  isBilly: boolean,
  position: PositionedMessage["position"]
) => {
  const joinsAbove = position === "middle" || position === "last";
  const joinsBelow = position === "middle" || position === "first";
  const top = joinsAbove ? tail : large;
  const bottom = joinsBelow ? tail : large;
  return isBilly
    ? {
        borderTopLeftRadius: top,
        borderBottomLeftRadius: bottom,
        borderTopRightRadius: large,
        borderBottomRightRadius: large,
      }
    : {
        borderTopRightRadius: top,
        borderBottomRightRadius: bottom,
        borderTopLeftRadius: large,
        borderBottomLeftRadius: large,
      };
};

export interface BubbleActions {
  onReply?: (target: ReplyTarget) => void;
  onOpenDocument?: (documentItemId: string) => void;
  onOpenOwnerProofLink?: OpenOwnerProofLink;
  undo?: UndoHandlers;
  pageCards?: PageCardHandlers;
}

const MessageBody = ({
  message,
  isBilly,
}: {
  message: PositionedMessage["message"];
  isBilly: boolean;
}) => {
  const colors = useColors();
  const { attachment, text, quote } = message;
  return (
    <>
      {quote ? (
        <MessageQuoteView
          quote={quote}
          ink={isBilly ? colors["ink-muted"] : colors["on-bubble-you"]}
          accent={isBilly ? colors.forest : colors["on-bubble-you"]}
        />
      ) : null}
      {attachment ? (
        <View style={{ marginBottom: text ? tokens.space["space-2"] : 0 }}>
          <AttachmentView
            attachment={attachment}
            ink={isBilly ? colors.ink : colors["on-bubble-you"]}
            mutedInk={isBilly ? colors["line-strong"] : colors["forest-soft"]}
            accent={isBilly ? colors.forest : colors["on-bubble-you"]}
            onAccent={isBilly ? colors["on-forest"] : colors.forest}
          />
        </View>
      ) : null}
      {text ? (
        <Text
          style={{
            color: isBilly ? colors.ink : colors["on-bubble-you"],
            fontSize: bodyText.size,
            lineHeight: messageLineHeight,
            letterSpacing: bodyText.tracking,
          }}
        >
          {text}
        </Text>
      ) : null}
    </>
  );
};

const avatarSlotWidth = singleLineBubbleHeight + tokens.space["space-1"];

const replyActionName = "reply";

const spokenTextOf = (message: ChatMessage) => {
  const sender = message.sender === "billy" ? "Billy" : "You";
  const quote =
    message.quote === undefined
      ? ""
      : `Reply to ${senderNameOf(message.quote)}: ${message.quote.text}. `;
  const file =
    message.attachment?.kind === "file" || message.attachment?.kind === "kept"
      ? `File ${message.attachment.name}`
      : "";
  const reaction =
    message.reaction === undefined ? "" : `. Billy reacted ${message.reaction}`;
  return `${sender}: ${quote}${[file, message.text].filter(Boolean).join(", ")}${reaction}`;
};

const documentItemIdOf = (message: ChatMessage) =>
  message.attachment?.kind === "file"
    ? message.attachment.documentItemId
    : undefined;

const openPropsOf = (
  message: ChatMessage,
  { onOpenDocument, pageCards }: BubbleActions
): PressableProps => {
  const { pageCard } = message;
  if (pageCard !== undefined && pageCards !== undefined) {
    return {
      onPress: () => pageCards.onOpen(pageCard.pageId),
      accessibilityRole: "button",
      accessibilityHint: "Opens the page",
    };
  }
  const documentItemId = documentItemIdOf(message);
  return documentItemId === undefined || onOpenDocument === undefined
    ? {}
    : {
        onPress: () => onOpenDocument(documentItemId),
        accessibilityRole: "button",
        accessibilityHint: "Opens the file to read or share",
      };
};

const replyPropsOf = (
  { replyTarget }: ChatMessage,
  onReply: BubbleActions["onReply"]
): PressableProps => {
  if (replyTarget === undefined || onReply === undefined) {
    return {};
  }
  const reply = () => {
    Haptics.selectionAsync();
    onReply(replyTarget);
  };
  return {
    onLongPress: reply,
    accessibilityActions: [{ name: replyActionName, label: "Reply" }],
    onAccessibilityAction: ({ nativeEvent }) => {
      if (nativeEvent.actionName === replyActionName) {
        reply();
      }
    },
  };
};

export const Bubble = ({
  message,
  position,
  onReply,
  onOpenDocument,
  onOpenOwnerProofLink,
  undo,
  pageCards,
}: PositionedMessage & BubbleActions) => {
  const colors = useColors();
  const { resolved, act, revert } = useSetItemOutcome();
  const isBilly = message.sender === "billy";
  const showsAvatar = isBilly && (position === "single" || position === "last");
  const startsGroup = position === "single" || position === "first";
  const { setItem, ownerProofLink, pageCard, reaction } = message;
  return (
    <View
      style={{
        flexDirection: "row",
        justifyContent: isBilly ? "flex-start" : "flex-end",
        paddingLeft: screenEdgeInset + (isBilly ? avatarSlotWidth : 0),
        paddingRight: screenEdgeInset,
        paddingTop: startsGroup
          ? tokens.space["space-2"]
          : tokens.space["space-1"],
      }}
    >
      <View style={message.rich ? { flex: 1 } : { maxWidth: "82%" }}>
        <View
          style={
            message.rich
              ? { alignSelf: "flex-start", maxWidth: "82%" }
              : undefined
          }
        >
          {showsAvatar ? (
            <View
              style={{
                position: "absolute",
                left: -avatarSlotWidth,
                bottom: 0,
              }}
            >
              <Avatar />
            </View>
          ) : null}
          {ownerProofLink ? (
            <OwnerProofLinkButton
              link={ownerProofLink}
              onOpen={onOpenOwnerProofLink}
            />
          ) : (
            <Pressable
              accessible={!setItem}
              accessibilityLabel={spokenTextOf(message)}
              {...openPropsOf(message, { onOpenDocument, pageCards })}
              {...replyPropsOf(message, onReply)}
              style={{
                paddingVertical: bubblePaddingVertical,
                paddingHorizontal: tokens.space["space-3"],
                backgroundColor: isBilly
                  ? colors["bubble-billy"]
                  : colors["bubble-you"],
                opacity: message.isPending ? pendingOpacity : 1,
                marginBottom: reaction === undefined ? 0 : reactionBadgeSpace,
                ...cornersOf(isBilly, position),
              }}
            >
              <PagePicture card={pageCard} handlers={pageCards} />
              <MessageBody message={message} isBilly={isBilly} />
              {setItem ? (
                <SetCardFooter
                  item={setItem}
                  resolved={resolved}
                  onRevert={revert}
                />
              ) : null}
              {reaction === undefined ? null : (
                <ReactionBadge emoji={reaction} isBilly={isBilly} />
              )}
            </Pressable>
          )}
        </View>
        {message.rich ? (
          <View style={{ marginTop: tokens.space["space-1"] }}>
            <RichCard kind={message.rich} />
          </View>
        ) : null}
        <OpenPageButton card={pageCard} handlers={pageCards} />
        <UndoButtons message={message} undo={undo} />
        {setItem?.actions?.length ? (
          <SetCardButtons
            item={setItem}
            isOpen={resolved === null}
            onAct={act}
          />
        ) : null}
      </View>
    </View>
  );
};
