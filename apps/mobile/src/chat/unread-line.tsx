import { Text, View } from "react-native";

import { tokens, useColors } from "../theme/theme";
import { screenEdgeInset } from "./metrics";

const { caption } = tokens.text;

export const UnreadLineRow = () => {
  const colors = useColors();
  const rule = { flex: 1, height: 1, backgroundColor: colors.forest };
  return (
    <View
      accessibilityRole="header"
      accessibilityLabel="Unread messages"
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: tokens.space["space-2"],
        paddingTop: tokens.space["space-3"],
        paddingHorizontal: screenEdgeInset,
      }}
    >
      <View style={rule} />
      <Text
        style={{
          color: colors.forest,
          fontSize: caption.size,
          lineHeight: caption.lineHeight,
          fontWeight: "600",
        }}
      >
        Unread
      </Text>
      <View style={rule} />
    </View>
  );
};
