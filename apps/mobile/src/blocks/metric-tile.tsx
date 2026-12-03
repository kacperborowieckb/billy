import { useState } from "react";
import { Text, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import Svg, { Circle, Polyline } from "react-native-svg";

import { PressableScale } from "../chat/pressable-scale";
import { labelStyle } from "../lab/lab-card";
import { standardEasing, standardMilliseconds } from "../theme/motion";
import { tokens, useColors } from "../theme/theme";

const width = 120;
const height = 36;
const padding = 4;
const arrives = FadeIn.duration(standardMilliseconds).easing(standardEasing);

const sparkPoints = (values: readonly number[]) => {
  const low = Math.min(...values);
  const span = Math.max(...values) - low || 1;
  const stepX = (width - 2 * padding) / (values.length - 1);
  return values.map((value, index) => ({
    x: padding + index * stepX,
    y: height - padding - ((value - low) / span) * (height - 2 * padding),
  }));
};

export interface MetricPeriod {
  label: string;
  values: readonly number[];
  delta: string;
}

export const MetricTile = ({
  name,
  unit,
  periods,
}: {
  name: string;
  unit: string;
  periods: readonly MetricPeriod[];
}) => {
  const colors = useColors();
  const [index, setIndex] = useState(0);
  const period = periods[index] ?? periods[0];
  if (!period) {
    return null;
  }
  const points = sparkPoints(period.values);
  const last = points.at(-1);
  const current = period.values.at(-1);

  return (
    <View style={{ gap: tokens.space["space-2"] }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <View>
          <Text style={labelStyle(colors["ink-muted"], "600")}>{name}</Text>
          <Text
            style={{
              color: colors.ink,
              fontSize: tokens.text.title.size,
              lineHeight: tokens.text.title.lineHeight,
              fontWeight: "700",
              fontVariant: ["tabular-nums"],
            }}
          >
            {current} {unit}
          </Text>
          <Text style={labelStyle(colors.forest, "700")}>{period.delta}</Text>
        </View>
        <Animated.View key={period.label} entering={arrives}>
          <Svg
            width={width}
            height={height}
            accessibilityLabel={`${name} trend`}
          >
            <Polyline
              points={points.map((point) => `${point.x},${point.y}`).join(" ")}
              fill="none"
              stroke={colors.forest}
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {last ? (
              <Circle cx={last.x} cy={last.y} r={3.5} fill={colors.forest} />
            ) : null}
          </Svg>
        </Animated.View>
      </View>
      <View style={{ flexDirection: "row", gap: tokens.space["space-1"] }}>
        {periods.map((option, optionIndex) => (
          <PressableScale
            key={option.label}
            label={`Show ${option.label}`}
            onPress={() => setIndex(optionIndex)}
            style={{
              paddingVertical: tokens.space["space-1"],
              paddingHorizontal: tokens.space["space-3"],
              borderRadius: tokens.radius["radius-pill"],
              backgroundColor:
                optionIndex === index ? colors.forest : colors["forest-soft"],
            }}
          >
            <Text
              style={labelStyle(
                optionIndex === index ? colors["on-forest"] : colors.forest,
                "700"
              )}
            >
              {option.label}
            </Text>
          </PressableScale>
        ))}
      </View>
    </View>
  );
};
