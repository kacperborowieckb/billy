import { SymbolView } from "expo-symbols";
import { Text, View } from "react-native";

import { tokens, useColors } from "../theme/theme";
import { CheckMark } from "./check-mark";
import { PressableScale } from "./pressable-scale";

const { body } = tokens.text;
const markSize = 20;
const disabledOpacity = 0.5;

export const BatchLineCheckbox = ({
  text,
  checked,
  disabled,
  onPress,
}: {
  text: string;
  checked: boolean;
  disabled: boolean;
  onPress: () => void;
}) => {
  const colors = useColors();
  return (
    <PressableScale
      label={text}
      checked={checked}
      disabled={disabled}
      onPress={onPress}
      style={{
        flexDirection: "row",
        alignItems: "flex-start",
        gap: tokens.space["space-2"],
        paddingVertical: tokens.space["space-1"],
        opacity: disabled ? disabledOpacity : 1,
      }}
    >
      <View
        style={{
          width: markSize,
          height: body.lineHeight,
          justifyContent: "center",
        }}
      >
        {checked ? (
          <CheckMark color={colors.forest} active size={markSize} />
        ) : (
          <SymbolView
            name="circle"
            tintColor={colors["ink-muted"]}
            size={markSize}
          />
        )}
      </View>
      <Text
        style={{
          flex: 1,
          color: checked ? colors.ink : colors["ink-muted"],
          fontSize: body.size,
          lineHeight: body.lineHeight,
        }}
      >
        {text}
      </Text>
    </PressableScale>
  );
};
