import * as Haptics from "expo-haptics";
import { Text, View } from "react-native";

import { PressableScale } from "../chat/pressable-scale";
import { labelStyle } from "../lab/lab-card";
import { tokens, useColors } from "../theme/theme";

export const ChoiceChips = ({
  options,
  value,
  onChange,
}: {
  options: readonly string[];
  value: string | null;
  onChange: (value: string) => void;
}) => {
  const colors = useColors();
  return (
    <View
      style={{
        flexDirection: "row",
        flexWrap: "wrap",
        gap: tokens.space["space-2"],
      }}
    >
      {options.map((option) => {
        const isSelected = option === value;
        return (
          <PressableScale
            key={option}
            label={option}
            onPress={() => {
              Haptics.selectionAsync();
              onChange(option);
            }}
            style={{
              paddingVertical: tokens.space["space-2"],
              paddingHorizontal: tokens.space["space-4"],
              borderRadius: tokens.radius["radius-pill"],
              backgroundColor: isSelected
                ? colors.forest
                : colors["forest-soft"],
            }}
          >
            <Text
              style={labelStyle(
                isSelected ? colors["on-forest"] : colors.forest,
                "700"
              )}
            >
              {option}
            </Text>
          </PressableScale>
        );
      })}
    </View>
  );
};
