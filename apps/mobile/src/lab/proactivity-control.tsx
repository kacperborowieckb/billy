import * as Haptics from "expo-haptics";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";

import { PressableScale } from "../chat/pressable-scale";
import { settleSpring } from "../theme/motion";
import { tokens, useColors } from "../theme/theme";
import { LabCard, bodyStyle, labelStyle } from "./lab-card";

const levels = [
  {
    label: "Quiet",
    note: "Billy speaks only when you ask, and for the Brief.",
  },
  { label: "Balanced", note: "One helpful nudge a day, never in Quiet Hours." },
  {
    label: "Chatty",
    note: "Billy keeps a closer eye and suggests more, within your Budget.",
  },
] as const;

const track = 4;

export const ProactivityControl = ({ bare }: { bare?: boolean }) => {
  const colors = useColors();
  const reducedMotion = useReducedMotion();
  const [index, setIndex] = useState(1);
  const [width, setWidth] = useState(0);
  const x = useSharedValue(0);
  const segment = (width - 2 * track) / levels.length;

  useEffect(() => {
    const target = index * segment;
    x.set(reducedMotion ? target : withSpring(target, settleSpring));
  }, [index, segment, reducedMotion, x]);

  const pillStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() }],
  }));

  return (
    <LabCard
      bare={bare}
      title="How proactive"
      idea="One control for how much Billy speaks first. The pill glides between steps and each step is a haptic detent."
    >
      <View
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        style={{
          flexDirection: "row",
          padding: track,
          borderRadius: tokens.radius["radius-pill"],
          backgroundColor: colors["surface-sunken"],
        }}
      >
        {width > 0 ? (
          <Animated.View
            style={[
              {
                position: "absolute",
                top: track,
                left: track,
                width: segment,
                bottom: track,
                borderRadius: tokens.radius["radius-pill"],
                backgroundColor: colors.forest,
              },
              pillStyle,
            ]}
          />
        ) : null}
        {levels.map((level, levelIndex) => (
          <PressableScale
            key={level.label}
            label={level.label}
            onPress={() => {
              Haptics.selectionAsync();
              setIndex(levelIndex);
            }}
            style={{
              flex: 1,
              alignItems: "center",
              paddingVertical: tokens.space["space-2"],
            }}
          >
            <Text
              style={labelStyle(
                index === levelIndex ? colors["on-forest"] : colors.ink,
                "700"
              )}
            >
              {level.label}
            </Text>
          </PressableScale>
        ))}
      </View>
      <Text
        style={{
          ...bodyStyle(colors["ink-muted"], "400"),
          marginTop: tokens.space["space-3"],
        }}
      >
        {levels[index]?.note}
      </Text>
    </LabCard>
  );
};
