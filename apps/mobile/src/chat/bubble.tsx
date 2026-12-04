import { Text, View } from "react-native";

import { tokens, useColors } from "../theme/theme";
import { AttachmentView } from "./attachment-view";
import { Avatar } from "./avatar";
import {
  bubblePaddingVertical,
  messageLineHeight,
  screenEdgeInset,
  singleLineBubbleHeight,
} from "./metrics";
import { OwnerProofLinkButton } from "./owner-proof-link-button";
import type { OpenOwnerProofLink } from "./owner-proof-link-button";
import { RichCard } from "./rich-card";
import { SetCardButtons, SetCardFooter } from "./set-card";
import type { PositionedMessage } from "./timeline";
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

const MessageBody = ({
  message,
  isBilly,
}: {
  message: PositionedMessage["message"];
  isBilly: boolean;
}) => {
  const colors = useColors();
  const { attachment, text } = message;
  return (
    <>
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

export const Bubble = ({
  message,
  position,
  onOpenOwnerProofLink,
}: PositionedMessage & { onOpenOwnerProofLink?: OpenOwnerProofLink }) => {
  const colors = useColors();
  const { resolved, act, revert } = useSetItemOutcome();
  const isBilly = message.sender === "billy";
  const showsAvatar = isBilly && (position === "single" || position === "last");
  const startsGroup = position === "single" || position === "first";
  const { setItem, ownerProofLink } = message;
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
            <View
              accessible={!setItem}
              accessibilityLabel={`${isBilly ? "Billy" : "You"}: ${message.text}`}
              style={{
                paddingVertical: bubblePaddingVertical,
                paddingHorizontal: tokens.space["space-3"],
                backgroundColor: isBilly
                  ? colors["bubble-billy"]
                  : colors["bubble-you"],
                opacity: message.isPending ? pendingOpacity : 1,
                ...cornersOf(isBilly, position),
              }}
            >
              <MessageBody message={message} isBilly={isBilly} />
              {setItem ? (
                <SetCardFooter
                  item={setItem}
                  resolved={resolved}
                  onRevert={revert}
                />
              ) : null}
            </View>
          )}
        </View>
        {message.rich ? (
          <View style={{ marginTop: tokens.space["space-1"] }}>
            <RichCard kind={message.rich} />
          </View>
        ) : null}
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
