import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import * as Haptics from "expo-haptics";
import { Image } from "expo-image";
import { SymbolView } from "expo-symbols";
import type { SFSymbol } from "expo-symbols";
import { Pressable, Text, View } from "react-native";

import { tokens } from "../theme/theme";
import { formatDuration } from "./format-duration";
import type { Attachment } from "./messages";

const { label, body } = tokens.text;
const photoWidth = 220;
const minPhotoHeight = 120;
const maxPhotoHeight = 300;
const bytesPerKilobyte = 1024;
const waveform = [
  6, 10, 16, 9, 20, 14, 8, 18, 12, 22, 10, 7, 15, 19, 9, 13, 21, 8, 11, 6,
];
const playButtonSize = 32;

interface AttachmentViewProps {
  attachment: Attachment;
  ink: string;
  mutedInk: string;
  accent: string;
  onAccent: string;
}

const PhotoAttachment = ({
  uri,
  width,
  height,
}: {
  uri: string;
  width: number;
  height: number;
}) => {
  const scaledHeight = Math.min(
    Math.max((photoWidth * height) / width, minPhotoHeight),
    maxPhotoHeight
  );
  return (
    <Image
      source={{ uri }}
      accessibilityLabel="Photo"
      contentFit="cover"
      style={{
        width: photoWidth,
        height: scaledHeight,
        borderRadius: tokens.radius["radius-md"],
      }}
    />
  );
};

const sizeLabel = (sizeBytes: number | undefined) => {
  if (sizeBytes === undefined) {
    return "";
  }
  return `${Math.max(1, Math.round(sizeBytes / bytesPerKilobyte))} KB`;
};

const FileAttachment = ({
  name,
  sizeBytes,
  symbol = "doc.fill",
  ink,
  mutedInk,
}: {
  name: string;
  sizeBytes?: number;
  symbol?: SFSymbol;
  ink: string;
  mutedInk: string;
}) => (
  <View
    accessible
    accessibilityLabel={`File ${name}`}
    style={{
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.space["space-2"],
      maxWidth: photoWidth,
    }}
  >
    <SymbolView name={symbol} tintColor={ink} size={24} />
    <View style={{ flexShrink: 1 }}>
      <Text
        numberOfLines={1}
        style={{
          color: ink,
          fontSize: body.size,
          lineHeight: body.lineHeight,
          fontWeight: "600",
        }}
      >
        {name}
      </Text>
      {sizeBytes === undefined ? null : (
        <Text
          style={{
            color: mutedInk,
            fontSize: label.size,
            lineHeight: label.lineHeight,
          }}
        >
          {sizeLabel(sizeBytes)}
        </Text>
      )}
    </View>
  </View>
);

const VoiceAttachment = ({
  uri,
  durationSeconds,
  ink,
  mutedInk,
  accent,
  onAccent,
}: {
  uri: string;
  durationSeconds: number;
} & Pick<AttachmentViewProps, "ink" | "mutedInk" | "accent" | "onAccent">) => {
  const player = useAudioPlayer(uri);
  const status = useAudioPlayerStatus(player);
  const total = status.duration > 0 ? status.duration : durationSeconds;
  const progress = total > 0 ? Math.min(status.currentTime / total, 1) : 0;
  const playedBars = Math.round(progress * waveform.length);

  const toggle = () => {
    Haptics.selectionAsync();
    if (status.playing) {
      player.pause();
      return;
    }
    if (status.didJustFinish || progress >= 1) {
      player.seekTo(0);
    }
    player.play();
  };

  return (
    <View
      accessible
      accessibilityLabel={`Voice memo, ${formatDuration(durationSeconds)}`}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: tokens.space["space-3"],
        minWidth: photoWidth - tokens.space["space-6"],
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={status.playing ? "Pause" : "Play"}
        onPress={toggle}
        style={{
          width: playButtonSize,
          height: playButtonSize,
          borderRadius: playButtonSize / 2,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: accent,
        }}
      >
        <SymbolView
          name={status.playing ? "pause.fill" : "play.fill"}
          tintColor={onAccent}
          size={14}
        />
      </Pressable>
      <View
        style={{
          flex: 1,
          flexDirection: "row",
          alignItems: "center",
          gap: 2,
          height: playButtonSize,
        }}
      >
        {waveform.map((barHeight, index) => (
          <View
            // oxlint-disable-next-line react/no-array-index-key
            key={`${barHeight}-${index}`}
            style={{
              flex: 1,
              height: barHeight,
              borderRadius: 1,
              backgroundColor: index < playedBars ? ink : mutedInk,
            }}
          />
        ))}
      </View>
      <Text
        style={{
          color: ink,
          fontSize: label.size,
          lineHeight: label.lineHeight,
          fontWeight: "600",
          fontVariant: ["tabular-nums"],
        }}
      >
        {formatDuration(status.playing ? status.currentTime : durationSeconds)}
      </Text>
    </View>
  );
};

const keptSymbols = {
  photo: "photo.fill",
  pdf: "doc.fill",
  voice: "waveform",
} as const;

export const AttachmentView = ({
  attachment,
  ink,
  mutedInk,
  accent,
  onAccent,
}: AttachmentViewProps) => {
  switch (attachment.kind) {
    case "photo": {
      return <PhotoAttachment {...attachment} />;
    }
    case "file": {
      return <FileAttachment {...attachment} ink={ink} mutedInk={mutedInk} />;
    }
    case "kept": {
      return (
        <FileAttachment
          name={attachment.name}
          symbol={keptSymbols[attachment.fileKind]}
          ink={ink}
          mutedInk={mutedInk}
        />
      );
    }
    case "voice": {
      return (
        <VoiceAttachment
          {...attachment}
          ink={ink}
          mutedInk={mutedInk}
          accent={accent}
          onAccent={onAccent}
        />
      );
    }
    default: {
      return null;
    }
  }
};
