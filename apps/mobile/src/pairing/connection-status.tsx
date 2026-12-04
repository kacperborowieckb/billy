import { Text, View } from "react-native";

import { labelStyle } from "../lab/lab-card";
import { tokens, useColors } from "../theme/theme";
import type { SocketStatus } from "./use-device-socket";

const statusText: Record<SocketStatus, string> = {
  connecting: "Connecting…",
  connected: "Connected",
  offline: "Offline, trying again",
};

export const ConnectionStatus = ({ status }: { status: SocketStatus }) => {
  const colors = useColors();
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{ alignItems: "center", paddingVertical: tokens.space["space-1"] }}
    >
      <Text
        style={labelStyle(
          status === "connected" ? colors.forest : colors["ink-muted"],
          "400"
        )}
      >
        {statusText[status]}
      </Text>
    </View>
  );
};
