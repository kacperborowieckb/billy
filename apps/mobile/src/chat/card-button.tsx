import { Text } from "react-native";
import type { StyleProp, ViewStyle } from "react-native";

import { tokens, useColors } from "../theme/theme";
import { PressableScale } from "./pressable-scale";

const { label } = tokens.text;
const disabledOpacity = 0.5;

export const CardButton = ({
  text,
  onPress,
  isPrimary = false,
  disabled = false,
  style,
}: {
  text: string;
  onPress: () => void;
  isPrimary?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) => {
  const colors = useColors();
  return (
    <PressableScale
      label={text}
      onPress={onPress}
      disabled={disabled}
      style={[
        {
          alignItems: "center",
          justifyContent: "center",
          paddingVertical: tokens.space["space-2"],
          paddingHorizontal: tokens.space["space-4"],
          borderRadius: tokens.radius["radius-md"],
          backgroundColor: isPrimary ? colors.forest : colors["forest-soft"],
          opacity: disabled ? disabledOpacity : 1,
        },
        style,
      ]}
    >
      <Text
        numberOfLines={1}
        style={{
          color: isPrimary ? colors["on-forest"] : colors.forest,
          fontSize: label.size,
          lineHeight: label.lineHeight,
          fontWeight: "700",
        }}
      >
        {text}
      </Text>
    </PressableScale>
  );
};
