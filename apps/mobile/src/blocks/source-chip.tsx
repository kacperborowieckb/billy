import type { ReactNode } from "react";
import { Text } from "react-native";

import { PressableScale } from "../chat/pressable-scale";
import { labelStyle } from "../lab/lab-card";
import { tokens, useColors } from "../theme/theme";

export const SourceChip = ({
  icon,
  text,
  onPress,
}: {
  icon: ReactNode;
  text: string;
  onPress: () => void;
}) => {
  const colors = useColors();
  return (
    <PressableScale
      label={`Source: ${text}`}
      onPress={onPress}
      style={{
        flexDirection: "row",
        alignItems: "center",
        alignSelf: "flex-start",
        gap: tokens.space["space-1"],
        paddingVertical: tokens.space["space-1"],
        paddingHorizontal: tokens.space["space-2"],
        borderRadius: tokens.radius["radius-pill"],
        borderWidth: 1,
        borderColor: colors.line,
        backgroundColor: colors["surface-sunken"],
      }}
    >
      {icon}
      <Text numberOfLines={1} style={labelStyle(colors["ink-muted"], "600")}>
        {text}
      </Text>
    </PressableScale>
  );
};
