import { Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { GlassSurface } from "../chat/glass-surface";
import { labelStyle } from "../lab/lab-card";
import { tokens, useColors } from "../theme/theme";
import type { SocketStatus } from "./use-device-socket";

const statusText: Record<Exclude<SocketStatus, "connected">, string> = {
  connecting: "Connecting…",
  offline: "Offline, trying again",
};

export const ConnectionStatus = ({ status }: { status: SocketStatus }) => {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  if (status === "connected") {
    return null;
  }
  return (
    <View
      accessibilityLiveRegion="polite"
      pointerEvents="none"
      style={{
        position: "absolute",
        top: insets.top + tokens.space["space-2"],
        left: 0,
        right: 0,
        alignItems: "center",
      }}
    >
      <GlassSurface
        style={{
          borderRadius: tokens.size["size-touch"] / 2,
          paddingHorizontal: tokens.space["space-4"],
          paddingVertical: tokens.space["space-2"],
        }}
      >
        <Text style={labelStyle(colors["ink-muted"], "400")}>
          {statusText[status]}
        </Text>
      </GlassSurface>
    </View>
  );
};
