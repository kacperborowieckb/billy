import type { Pairing } from "@repo/contracts/device-socket";
import { Redirect, Stack } from "expo-router";
import { useRef, useState } from "react";
import type { ComponentRef } from "react";
import { ScrollView, View } from "react-native";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Bubble } from "../src/chat/bubble";
import { Composer } from "../src/chat/composer";
import { sampleConversation } from "../src/chat/messages";
import type { Attachment, ChatEntry } from "../src/chat/messages";
import { TimeSeparatorRow } from "../src/chat/time-separator";
import { buildTimeline } from "../src/chat/timeline";
import { ConnectionTitle } from "../src/pairing/connection-title";
import { usePairing } from "../src/pairing/pairing-provider";
import { useDeviceSocket } from "../src/pairing/use-device-socket";
import { tokens } from "../src/theme/theme";

const composerGap = tokens.space["space-2"];
const composerOverlap = tokens.size["size-touch"] + tokens.space["space-3"];

const youMessage = (id: string, text: string): ChatEntry => ({
  kind: "message",
  id,
  sender: "you",
  text,
});

const ChatScreen = () => {
  const [entries, setEntries] =
    useState<readonly ChatEntry[]>(sampleConversation);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const insets = useSafeAreaInsets();
  const sticksToEnd = useRef(false);
  const restingBottom = Math.max(insets.bottom, composerGap);

  const followNewMessage = () => {
    if (sticksToEnd.current) {
      sticksToEnd.current = false;
      scrollRef.current?.scrollToEnd({ animated: true });
    }
  };

  const send = (text: string) => {
    sticksToEnd.current = true;
    setEntries((current) => [
      ...current,
      youMessage(`you-${current.length}`, text),
    ]);
  };

  const attach = (attachment: Attachment) => {
    sticksToEnd.current = true;
    setEntries((current) => [
      ...current,
      { ...youMessage(`you-${current.length}`, ""), attachment },
    ]);
  };

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        ref={scrollRef}
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode="interactive"
        onContentSizeChange={followNewMessage}
        contentContainerStyle={{
          paddingBottom: composerOverlap + restingBottom,
        }}
      >
        {buildTimeline(entries).map((item) =>
          item.kind === "time" ? (
            <TimeSeparatorRow
              key={item.separator.id}
              text={item.separator.text}
            />
          ) : (
            <Bubble key={item.positioned.message.id} {...item.positioned} />
          )
        )}
      </ScrollView>
      <KeyboardStickyView
        offset={{ closed: 0, opened: restingBottom - composerGap }}
        style={{ position: "absolute", left: 0, right: 0, bottom: 0 }}
      >
        <View style={{ paddingBottom: restingBottom }}>
          <Composer onSend={send} onAttach={attach} />
        </View>
      </KeyboardStickyView>
    </View>
  );
};

const ConnectedHeader = ({ pairing }: { pairing: Pairing }) => {
  const status = useDeviceSocket(pairing);
  return (
    <Stack.Screen
      options={{ headerTitle: () => <ConnectionTitle status={status} /> }}
    />
  );
};

export default function HomeScreen() {
  const { state } = usePairing();
  if (state.status === "loading") {
    return null;
  }
  if (state.status === "unpaired") {
    return <Redirect href="/connect" />;
  }
  return (
    <>
      <ConnectedHeader pairing={state.pairing} />
      <ChatScreen />
    </>
  );
}
