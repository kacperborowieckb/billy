import { Text } from "react-native";

import { tokens, useColors } from "../theme/theme";

const { caption } = tokens.text;

export const TimeSeparatorRow = ({ text }: { text: string }) => {
  const colors = useColors();
  return (
    <Text
      style={{
        textAlign: "center",
        color: colors["ink-muted"],
        fontSize: caption.size,
        lineHeight: caption.lineHeight,
        fontWeight: "600",
        paddingTop: tokens.space["space-3"],
      }}
    >
      {text}
    </Text>
  );
};
