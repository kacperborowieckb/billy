import { useLocalSearchParams } from "expo-router";
import { Text, View } from "react-native";

import { bodyStyle, labelStyle } from "../src/lab/lab-card";
import { tokens, useColors } from "../src/theme/theme";

export default function DetailScreen() {
  const colors = useColors();
  const { title, source, body } = useLocalSearchParams<{
    title: string;
    source: string;
    body: string;
  }>();
  return (
    <View
      style={{
        flex: 1,
        padding: tokens.space["space-5"],
        gap: tokens.space["space-2"],
        backgroundColor: colors.surface,
      }}
    >
      <Text style={labelStyle(colors["ink-muted"], "700")}>{source}</Text>
      <Text
        style={{
          color: colors.ink,
          fontSize: tokens.text.title.size,
          lineHeight: tokens.text.title.lineHeight,
          fontWeight: "700",
        }}
      >
        {title}
      </Text>
      <Text style={bodyStyle(colors.ink, "400")}>{body}</Text>
    </View>
  );
}
