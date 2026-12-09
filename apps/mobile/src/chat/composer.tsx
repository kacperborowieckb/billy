import { ownerTextMaxLength } from "@repo/contracts/transcript";
import * as Haptics from "expo-haptics";
import { SymbolView } from "expo-symbols";
import { useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import Animated, { useReducedMotion } from "react-native-reanimated";
import type { CSSAnimationProperties } from "react-native-reanimated";

import { tokens, useColors } from "../theme/theme";
import { AttachMenu } from "./attach-menu";
import { formatDuration } from "./format-duration";
import { GlassButton } from "./glass-button";
import { GlassSurface } from "./glass-surface";
import { LiveWaveform } from "./live-waveform";
import { screenEdgeInset } from "./metrics";
import type { PickedAttachment } from "./pending-file";
import { useVoiceRecorder } from "./use-voice-recorder";

const bodyLarge = tokens.text["body-lg"];
const touch = tokens.size["size-touch"];

const pulse: CSSAnimationProperties = {
  animationName: { from: { opacity: 1 }, to: { opacity: 0.25 } },
  animationDuration: "800ms",
  animationIterationCount: "infinite",
  animationDirection: "alternate",
  animationTimingFunction: "ease-in-out",
};

const SendButton = ({
  onPress,
  label = "Send",
}: {
  onPress: () => void;
  label?: string;
}) => {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{
        width: touch,
        height: touch,
        borderRadius: touch / 2,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: colors.forest,
      }}
    >
      <SymbolView
        name="arrow.up"
        tintColor={colors["on-forest"]}
        size={18}
        weight="bold"
      />
    </Pressable>
  );
};

const inputVerticalPadding = (touch - bodyLarge.lineHeight) / 2;
const maxInputHeight = 120;

const RecordingPill = ({
  seconds,
  decibels,
}: {
  seconds: number;
  decibels: number | undefined;
}) => {
  const colors = useColors();
  const reducedMotion = useReducedMotion();
  return (
    <GlassSurface
      style={{
        flex: 1,
        height: touch,
        borderRadius: touch / 2,
        paddingHorizontal: tokens.space["space-4"],
        flexDirection: "row",
        alignItems: "center",
        gap: tokens.space["space-2"],
      }}
    >
      <Animated.View
        style={[
          {
            width: 10,
            height: 10,
            borderRadius: 5,
            backgroundColor: colors.danger,
          },
          reducedMotion ? null : pulse,
        ]}
      />
      <Text
        accessibilityLabel={`Recording, ${formatDuration(seconds)}`}
        style={{
          color: colors.ink,
          fontSize: bodyLarge.size,
          lineHeight: bodyLarge.lineHeight,
          fontWeight: "600",
          fontVariant: ["tabular-nums"],
        }}
      >
        {formatDuration(seconds)}
      </Text>
      <LiveWaveform decibels={decibels} />
    </GlassSurface>
  );
};

export const Composer = ({
  onSend,
  onAttach,
}: {
  onSend: (text: string) => void;
  onAttach?: (attachment: PickedAttachment, caption: string) => void;
}) => {
  const colors = useColors();
  const voice = useVoiceRecorder();
  const [draft, setDraft] = useState("");
  const canSend = draft.trim().length > 0;

  const send = () => {
    onSend(draft.trim());
    setDraft("");
  };

  const attach = (attachment: PickedAttachment) => {
    onAttach?.(attachment, draft.trim());
    setDraft("");
  };

  const sendVoiceMemo = async () => {
    const memo = await voice.finish();
    if (memo) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      attach(memo);
    }
  };

  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "flex-end",
        gap: tokens.space["space-2"],
        paddingHorizontal: screenEdgeInset,
      }}
    >
      {voice.isRecording ? (
        <GlassButton
          label="Discard voice memo"
          symbol="trash"
          onPress={voice.cancel}
        />
      ) : null}
      {!voice.isRecording && onAttach ? <AttachMenu onAttach={attach} /> : null}
      {voice.isRecording ? (
        <RecordingPill
          seconds={voice.durationSeconds}
          decibels={voice.meteringDecibels}
        />
      ) : (
        <GlassSurface
          isInteractive
          style={{
            flex: 1,
            borderRadius: touch / 2,
            paddingHorizontal: tokens.space["space-4"],
          }}
        >
          <TextInput
            accessibilityLabel="Message Billy"
            placeholder="Message Billy"
            placeholderTextColor={colors["ink-muted"]}
            value={draft}
            onChangeText={setDraft}
            multiline
            maxLength={ownerTextMaxLength}
            style={{
              maxHeight: maxInputHeight,
              minHeight: touch,
              paddingTop: inputVerticalPadding,
              paddingBottom: inputVerticalPadding,
              color: colors.ink,
              fontSize: bodyLarge.size,
              lineHeight: bodyLarge.lineHeight,
            }}
          />
        </GlassSurface>
      )}
      {voice.isRecording ? (
        <SendButton onPress={sendVoiceMemo} label="Send voice memo" />
      ) : null}
      {voice.isRecording || !canSend ? null : <SendButton onPress={send} />}
      {voice.isRecording || canSend || !onAttach ? null : (
        <GlassButton
          label="Record a voice memo"
          symbol="mic"
          onPress={voice.start}
        />
      )}
    </View>
  );
};
