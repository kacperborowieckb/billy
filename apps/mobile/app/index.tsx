import type { Pairing } from "@repo/contracts/device-socket";
import type { DocumentFrame } from "@repo/contracts/transcript";
import { Redirect, useRouter } from "expo-router";
import { useEffect, useRef } from "react";
import type { ComponentRef } from "react";
import { ActivityIndicator, Alert, Text, View } from "react-native";
import type {
  NativeScrollEvent,
  NativeSyntheticEvent,
  ScrollView,
} from "react-native";
import {
  KeyboardChatScrollView,
  KeyboardStickyView,
} from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ApprovalCard } from "../src/chat/approval-card";
import { storedUriOf } from "../src/chat/attachment-store";
import { Bubble } from "../src/chat/bubble";
import { useChat } from "../src/chat/chat-provider";
import { Composer } from "../src/chat/composer";
import { GlassMenu } from "../src/chat/glass-menu";
import type { OwnerProofLink } from "../src/chat/messages";
import { screenEdgeInset } from "../src/chat/metrics";
import { clearOpenedDocuments, openDocument } from "../src/chat/open-document";
import type { PickedAttachment } from "../src/chat/pending-file";
import { ReplyBar } from "../src/chat/reply-bar";
import { useReplyTarget } from "../src/chat/reply-target";
import { TimeSeparatorRow } from "../src/chat/time-separator";
import { buildTimeline } from "../src/chat/timeline";
import { chatEntriesOf } from "../src/chat/transcript-state";
import { TypingBubble } from "../src/chat/typing-bubble";
import { UnreadLineRow } from "../src/chat/unread-line";
import type { TranscriptChat } from "../src/chat/use-transcript-chat";
import { ConnectionStatus } from "../src/pairing/connection-status";
import { openOwnerProofLink } from "../src/pairing/owner-proof-link";
import { usePairing } from "../src/pairing/pairing-provider";
import { tokens, useColors } from "../src/theme/theme";

const composerGap = tokens.space["space-2"];
const composerOverlap = tokens.size["size-touch"] + tokens.space["space-5"];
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

const usePageOpener = () => {
  const router = useRouter();
  return (pageId: string) =>
    router.push({ pathname: "/pages/[page]", params: { page: pageId } });
};

const useLiveViewOpener = () => {
  const router = useRouter();
  return (jobId: string) =>
    router.push({ pathname: "/live/[job]", params: { job: jobId } });
};

const ChatScreen = ({
  chat,
  pairing,
}: {
  chat: TranscriptChat;
  pairing: Pairing;
}) => {
  const [replyTarget, setReplyTarget] = useReplyTarget();
  const openDocumentItem = useDocumentOpener(chat);
  const openPage = usePageOpener();
  const openLiveView = useLiveViewOpener();
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const insets = useSafeAreaInsets();
  const isNearEnd = useRef(true);
  const restingBottom = Math.max(insets.bottom, composerGap);
  const entries = chatEntriesOf(chat.transcript, new Date(), {
    unreadAfter: chat.unreadAfter,
    localUriOf: storedUriOf,
  });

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

  const attach = async (attachment: PickedAttachment, caption: string) => {
    isNearEnd.current = true;
    setReplyTarget(undefined);
    try {
      await chat.sendFile(attachment, caption, replyTarget);
    } catch (error) {
      console.warn("The file was not kept for the upload", error);
      Alert.alert("The file could not be attached.");
    }
  };

  return (
    <View style={{ flex: 1 }}>
      <KeyboardChatScrollView
        ref={scrollRef}
        offset={restingBottom - composerGap}
        keyboardDismissMode="interactive"
        maintainVisibleContentPosition={{ minIndexForVisible: 1 }}
        onContentSizeChange={followNewMessage}
        onScroll={trackPosition}
        scrollEventThrottle={100}
        contentContainerStyle={{
          paddingTop:
            insets.top + tokens.size["size-touch"] + tokens.space["space-3"],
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
                  unticked={chat.untickedLines}
                  handlers={{
                    onAnswer: chat.pressApproval,
                    onDetails: chat.showApprovalDetails,
                    onToggleLine: chat.toggleLine,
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
                  pageCards={{
                    onOpen: openPage,
                    isConnected: chat.status === "connected",
                    readPicture: chat.readDocument,
                  }}
                  undo={{
                    presses: chat.undoPresses,
                    onUndo: chat.pressUndo,
                    onWatch: openLiveView,
                  }}
                />
              );
            }
          }
        })}
        {chat.isTyping ? <TypingBubble /> : null}
      </KeyboardChatScrollView>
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
          <Composer onSend={send} onAttach={attach} />
        </View>
      </KeyboardStickyView>
    </View>
  );
};

const MoreMenu = () => {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={{
        position: "absolute",
        top: insets.top + tokens.space["space-2"],
        right: screenEdgeInset,
      }}
    >
      <GlassMenu
        symbol="ellipsis"
        items={[
          {
            label: "Pages",
            systemImage: "doc.richtext",
            onPress: () => router.push("/pages"),
          },
          {
            label: "Devices",
            systemImage: "iphone",
            onPress: () => router.push("/devices"),
          },
          {
            label: "Allowed without asking",
            systemImage: "checkmark.shield",
            onPress: () => router.push("/grants"),
          },
          {
            label: "Future ideas",
            systemImage: "sparkles",
            onPress: () => router.push("/lab"),
          },
        ]}
      />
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
    <ChatScreen chat={chat} pairing={pairing} />
    <ConnectionStatus status={chat.status} />
    <MoreMenu />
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
