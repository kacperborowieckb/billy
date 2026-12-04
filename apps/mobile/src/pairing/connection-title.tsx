import { Text, View } from "react-native";
import type { TextStyle } from "react-native";

import { labelStyle } from "../lab/lab-card";
import { tokens, useColors } from "../theme/theme";
import type { SocketStatus } from "./use-device-socket";

const statusText: Record<SocketStatus, string> = {
  connecting: "Connecting…",
  connected: "Connected",
  offline: "Offline, trying again",
};

export const ConnectionTitle = ({ status }: { status: SocketStatus }) => {
  const colors = useColors();
  const title = tokens.text["label-lg"];
  return (
    <View
      accessible
      accessibilityLabel={`Billy, ${statusText[status]}`}
      style={{ alignItems: "center" }}
    >
      <Text
        style={{
          color: colors.ink,
          fontSize: title.size,
          lineHeight: title.lineHeight,
          fontWeight: String(title.weight) as TextStyle["fontWeight"],
        }}
      >
        Billy
      </Text>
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
