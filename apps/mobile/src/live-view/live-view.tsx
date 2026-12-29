import type { Pairing } from "@repo/contracts/device-socket";
import { useEffect } from "react";
import { AccessibilityInfo, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { NativeButton } from "../blocks/native-button";
import { bodyStyle } from "../lab/lab-card";
import { tokens, useColors } from "../theme/theme";
import type { ColorName } from "../theme/theme";
import { LivePicture } from "./live-picture";
import type { LiveScreenState } from "./live-screen-state";
import { useLiveView } from "./use-live-view";

const { space } = tokens;

const stateColors: Readonly<Record<LiveScreenState["state"], ColorName>> = {
  live: "forest",
  old: "danger",
  opening: "ink-muted",
  no_browser: "ink-muted",
  ended: "ink-muted",
};

const useSpokenChanges = ({ stateText, words, note }: LiveScreenState) => {
  const spoken = [stateText, words, note]
    .filter((text) => text !== "")
    .join(". ");
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(spoken);
  }, [spoken]);
};

const LiveHeader = ({ state, stateText, line }: LiveScreenState) => {
  const colors = useColors();
  return (
    <View
      style={{
        gap: space["space-1"],
        paddingHorizontal: space["space-4"],
        paddingVertical: space["space-3"],
      }}
    >
      <Text style={bodyStyle(colors[stateColors[state]], "600")}>
        {stateText}
      </Text>
      {line === "" ? null : (
        <Text
          style={bodyStyle(
            state === "old" ? colors["ink-muted"] : colors.ink,
            "400"
          )}
        >
          {line}
        </Text>
      )}
    </View>
  );
};

const LiveWords = ({ words }: { words: string }) => {
  const colors = useColors();
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors["surface-sunken"] }}
      contentContainerStyle={{ padding: space["space-4"] }}
    >
      <Text style={bodyStyle(colors.ink, "400")}>{words}</Text>
    </ScrollView>
  );
};

const LiveFooter = ({
  note,
  stop,
  onStop,
}: Pick<LiveScreenState, "note" | "stop"> & { onStop: () => void }) => {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={{
        gap: space["space-2"],
        paddingHorizontal: space["space-4"],
        paddingTop: space["space-3"],
        paddingBottom: Math.max(insets.bottom, space["space-3"]),
      }}
    >
      {note === "" ? null : (
        <Text style={bodyStyle(colors["ink-muted"], "400")}>{note}</Text>
      )}
      {stop === "hidden" ? null : (
        <NativeButton
          label={stop === "waiting" ? "Stopping…" : "Stop"}
          onPress={onStop}
          disabled={stop === "waiting"}
        />
      )}
    </View>
  );
};

export const LiveView = ({
  pairing,
  jobId,
}: {
  pairing: Pairing;
  jobId: string;
}) => {
  const { screen, stop, endPictureLoad } = useLiveView(pairing, jobId);
  useSpokenChanges(screen);
  return (
    <View style={{ flex: 1 }}>
      <LiveHeader {...screen} />
      {screen.pictureUri === undefined ? (
        <LiveWords words={screen.words} />
      ) : (
        <LivePicture
          uri={screen.pictureUri}
          isOld={screen.state === "old"}
          onLoadEnd={endPictureLoad}
        />
      )}
      <LiveFooter note={screen.note} stop={screen.stop} onStop={stop} />
    </View>
  );
};
