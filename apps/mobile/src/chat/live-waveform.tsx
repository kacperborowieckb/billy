import { useEffect, useState } from "react";
import { View } from "react-native";
import type { ViewStyle } from "react-native";
import Animated, { useReducedMotion } from "react-native-reanimated";
import type { CSSTransitionProperties } from "react-native-reanimated";

import { tokens, useColors } from "../theme/theme";

const barCount = 28;
const barWidth = 3;
const barHeight = 28;
const quietestDecibels = -50;
const minimumLevel = 0.12;
const levelCurve = 1.4;
const barTransitionMilliseconds = 90;

const levelOf = (decibels: number | undefined) => {
  if (decibels === undefined) {
    return minimumLevel;
  }
  const clamped = Math.min(0, Math.max(quietestDecibels, decibels));
  const linear = (clamped - quietestDecibels) / -quietestDecibels;
  return Math.max(minimumLevel, linear ** levelCurve);
};

const barTransition: ViewStyle & CSSTransitionProperties = {
  transitionProperty: "transform",
  transitionDuration: `${barTransitionMilliseconds}ms`,
  transitionTimingFunction: "linear",
};

export const LiveWaveform = ({
  decibels,
}: {
  decibels: number | undefined;
}) => {
  const colors = useColors();
  const reducedMotion = useReducedMotion();
  const [levels, setLevels] = useState<number[]>(() =>
    Array.from({ length: barCount }, () => minimumLevel)
  );

  useEffect(() => {
    setLevels((current) => [...current.slice(1), levelOf(decibels)]);
  }, [decibels]);

  return (
    <View
      accessibilityElementsHidden
      style={{
        flex: 1,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        height: barHeight,
      }}
    >
      {levels.map((level, index) => (
        <Animated.View
          // oxlint-disable-next-line react/no-array-index-key
          key={index}
          style={[
            {
              width: barWidth,
              height: barHeight,
              borderRadius: tokens.radius["radius-tail"] / 2,
              backgroundColor: colors.forest,
              transform: [{ scaleY: level }],
            },
            reducedMotion ? null : barTransition,
          ]}
        />
      ))}
    </View>
  );
};
