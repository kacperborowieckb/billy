import {
  GlassView,
  isGlassEffectAPIAvailable,
  isLiquidGlassAvailable,
} from "expo-glass-effect";
import type { ReactNode } from "react";
import { View } from "react-native";
import type { StyleProp, ViewStyle } from "react-native";

import { useColors } from "../theme/theme";

const hairline = 1;

export const GlassSurface = ({
  style,
  isInteractive,
  children,
}: {
  style: StyleProp<ViewStyle>;
  isInteractive?: boolean;
  children: ReactNode;
}) => {
  const colors = useColors();
  if (isLiquidGlassAvailable() && isGlassEffectAPIAvailable()) {
    return (
      <GlassView isInteractive={isInteractive} style={style}>
        {children}
      </GlassView>
    );
  }
  return (
    <View
      style={[
        style,
        {
          backgroundColor: colors["surface-raised"],
          outlineWidth: hairline,
          outlineOffset: -hairline,
          outlineColor: colors.line,
        },
      ]}
    >
      {children}
    </View>
  );
};
