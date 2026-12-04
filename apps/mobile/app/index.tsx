import type { Pairing } from "@repo/contracts/device-socket";
import type { DocumentFrame } from "@repo/contracts/transcript";
import { Redirect } from "expo-router";
import { useEffect, useRef, useState } from "react";
import type { ComponentRef } from "react";
import { ActivityIndicator, Alert, ScrollView, Text, View } from "react-native";
import type { NativeScrollEvent, NativeSyntheticEvent } from "react-native";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ApprovalCard } from "../src/chat/approval-card";
import { Bubble } from "../src/chat/bubble";
import { useChat } from "../src/chat/chat-provider";
import { Composer } from "../src/chat/composer";
import type { OwnerProofLink, ReplyTarget } from "../src/chat/messages";
import { screenEdgeInset } from "../src/chat/metrics";
import { clearOpenedDocuments, openDocument } from "../src/chat/open-document";
import { ReplyBar } from "../src/chat/reply-bar";
import { TimeSeparatorRow } from "../src/chat/time-separator";
import { buildTimeline } from "../src/chat/timeline";
import { chatEntriesOf } from "../src/chat/transcript-state";
import { UnreadLineRow } from "../src/chat/unread-line";
import type { TranscriptChat } from "../src/chat/use-transcript-chat";
import { ConnectionStatus } from "../src/pairing/connection-status";
import { openOwnerProofLink } from "../src/pairing/owner-proof-link";
import { usePairing } from "../src/pairing/pairing-provider";
import { tokens, useColors } from "../src/theme/theme";

const composerGap = tokens.space["space-2"];
const composerOverlap = tokens.size["size-touch"] + tokens.space["space-3"];
const replyBarOverlap = tokens.size["size-touch"] + tokens.space["space-4"];

const nearStartOffset = 80;

const nearEndDistance = 120;

const TranscriptStart = ({
  transcript,
}: Pick<TranscriptChat, "transcript">) => {
  const colors = useColors();
  if (transcript.hasOlder === undefined || transcript.hasOlder) {
    return transcript.readingOlder ? (
      <ActivityIndicator style={{ paddingTop: tokens.space["space-3"] }} />
    ) : null;
  }
  if (!transcript.earlierMessagesInTelegram) {
    return null;
  }
  return (
    <Text
      style={{
        textAlign: "center",
        color: colors["ink-muted"],
        fontSize: tokens.text.caption.size,
        lineHeight: tokens.text.caption.lineHeight,
        paddingTop: tokens.space["space-3"],
      }}
    >
      Earlier messages are in Telegram
    </Text>
  );
};

const TypingLine = () => {
  const colors = useColors();
  return (
    <Text
      accessibilityLiveRegion="polite"
      style={{
        color: colors["ink-muted"],
        fontSize: tokens.text.caption.size,
        lineHeight: tokens.text.caption.lineHeight,
        paddingTop: tokens.space["space-2"],
        paddingHorizontal: screenEdgeInset,
      }}
    >
      Billy is typing…
    </Text>
  );
};

const documentNotOpenedText =
  "The file could not be opened. Check the connection and try again.";

const useDocumentOpener = (chat: TranscriptChat) => {
  const opening = useRef(false);
  useEffect(() => {
    try {
      clearOpenedDocuments();
    } catch (error) {
      console.warn("The opened documents were not cleared", error);
    }
  }, []);
  const showDocument = async (document: DocumentFrame | undefined) => {
    try {
      if (document === undefined) {
        Alert.alert(documentNotOpenedText);
        return;
      }
      await openDocument(document);
    } catch {
      Alert.alert(documentNotOpenedText);
    } finally {
      opening.current = false;
    }
  };
  return (documentItemId: string) => {
    if (opening.current) {
      return;
    }
    opening.current = true;
    chat.readDocument(documentItemId, showDocument);
  };
};

const ChatScreen = ({
  chat,
  pairing,
}: {
  chat: TranscriptChat;
  pairing: Pairing;
}) => {
  const [replyTarget, setReplyTarget] = useState<ReplyTarget | undefined>(
    undefined
  );
  const openDocumentItem = useDocumentOpener(chat);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const insets = useSafeAreaInsets();
  const isNearEnd = useRef(true);
  const restingBottom = Math.max(insets.bottom, composerGap);
  const entries = chatEntriesOf(chat.transcript, new Date(), chat.unreadAfter);

  const followNewMessage = () => {
    if (isNearEnd.current) {
      scrollRef.current?.scrollToEnd({ animated: true });
    }
  };

  const trackPosition = ({
    nativeEvent,
  }: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = nativeEvent;
    isNearEnd.current =
      contentSize.height - contentOffset.y - layoutMeasurement.height <
      nearEndDistance;
    if (contentOffset.y < nearStartOffset) {
      chat.readOlder();
    }
  };

  const openLink = async ({ edgePath }: OwnerProofLink) => {
    const result = await openOwnerProofLink(pairing, edgePath);
    if (result.kind === "refused") {
      Alert.alert("The button did not open", result.message);
    }
  };

  const send = (text: string) => {
    isNearEnd.current = true;
    chat.sendText(text, replyTarget);
    setReplyTarget(undefined);
  };

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        ref={scrollRef}
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode="interactive"
        maintainVisibleContentPosition={{ minIndexForVisible: 1 }}
        onContentSizeChange={followNewMessage}
        onScroll={trackPosition}
        scrollEventThrottle={100}
        contentContainerStyle={{
          paddingBottom:
            composerOverlap +
            restingBottom +
            (replyTarget === undefined ? 0 : replyBarOverlap),
        }}
      >
        <TranscriptStart transcript={chat.transcript} />
        {buildTimeline(entries).map((item) => {
          switch (item.kind) {
            case "time": {
              return (
                <TimeSeparatorRow
                  key={item.separator.id}
                  text={item.separator.text}
                />
              );
            }
            case "unread": {
              return <UnreadLineRow key={item.line.id} />;
            }
            case "approvals": {
              return (
                <ApprovalCard
                  key={item.card.id}
                  card={item.card}
                  presses={chat.presses}
                  handlers={{
                    onAnswer: chat.pressApproval,
                    onDetails: chat.showApprovalDetails,
                  }}
                />
              );
            }
            default: {
              return (
                <Bubble
                  key={item.positioned.message.id}
                  {...item.positioned}
                  onOpenOwnerProofLink={openLink}
                  onReply={setReplyTarget}
                  onOpenDocument={openDocumentItem}
                />
              );
            }
          }
        })}
        {chat.isTyping ? <TypingLine /> : null}
      </ScrollView>
      <KeyboardStickyView
        offset={{ closed: 0, opened: restingBottom - composerGap }}
        style={{ position: "absolute", left: 0, right: 0, bottom: 0 }}
      >
        <View style={{ paddingBottom: restingBottom }}>
          {replyTarget === undefined ? null : (
            <ReplyBar
              target={replyTarget}
              onCancel={() => setReplyTarget(undefined)}
            />
          )}
          <Composer onSend={send} />
        </View>
      </KeyboardStickyView>
    </View>
  );
};

const LiveChat = ({
  chat,
  pairing,
}: {
  chat: TranscriptChat;
  pairing: Pairing;
}) => (
  <View style={{ flex: 1 }}>
    <ConnectionStatus status={chat.status} />
    <ChatScreen chat={chat} pairing={pairing} />
  </View>
);

export default function HomeScreen() {
  const { state } = usePairing();
  const chat = useChat();
  if (state.status === "unpaired") {
    return <Redirect href="/connect" />;
  }
  return state.status === "paired" && chat !== undefined ? (
    <LiveChat chat={chat} pairing={state.pairing} />
  ) : null;
}
