import { View } from "react-native";
import type { ViewStyle } from "react-native";
import Animated, {
  FadeIn,
  cubicBezier,
  useReducedMotion,
} from "react-native-reanimated";
import type { CSSAnimationProperties } from "react-native-reanimated";

import { standardEasing, standardMilliseconds } from "../theme/motion";
import { tokens, useColors } from "../theme/theme";
import { Avatar } from "./avatar";
import {
  bubblePaddingVertical,
  screenEdgeInset,
  singleLineBubbleHeight,
} from "./metrics";

const dotCount = 3;
const dotSize = tokens.space["space-2"];
const dotGap = tokens.space["space-1"];
const dotLift = tokens.space["space-1"] / 2;
const restingOpacity = 0.35;
const cycleMilliseconds = tokens.motion["duration-typing"].milliseconds;
const dotStepMilliseconds = cycleMilliseconds / dotCount;
const avatarGap = tokens.space["space-1"];

const [x1, y1, x2, y2] = tokens.motion["easing-float"].cubicBezier;
const floatTimingFunction = cubicBezier(x1, y1, x2, y2);

const pulseKeyframes = {
  "0%": { opacity: restingOpacity },
  "30%": { opacity: 1 },
  "60%": { opacity: restingOpacity },
  "100%": { opacity: restingOpacity },
};

const pulseAndLiftKeyframes = {
  "0%": { opacity: restingOpacity, transform: [{ translateY: 0 }] },
  "30%": { opacity: 1, transform: [{ translateY: -dotLift }] },
  "60%": { opacity: restingOpacity, transform: [{ translateY: 0 }] },
  "100%": { opacity: restingOpacity, transform: [{ translateY: 0 }] },
};

const dotAnimationOf = (
  index: number,
  reducedMotion: boolean
): ViewStyle & CSSAnimationProperties => ({
  animationName: reducedMotion ? pulseKeyframes : pulseAndLiftKeyframes,
  animationDuration: `${cycleMilliseconds}ms`,
  animationDelay: `${index * dotStepMilliseconds}ms`,
  animationIterationCount: "infinite",
  animationTimingFunction: floatTimingFunction,
  animationFillMode: "backwards",
});

const bubbleEntering =
  FadeIn.duration(standardMilliseconds).easing(standardEasing);

const TypingDot = ({ index }: { index: number }) => {
  const colors = useColors();
  const reducedMotion = useReducedMotion();
  return (
    <Animated.View
      style={[
        {
          width: dotSize,
          height: dotSize,
          borderRadius: dotSize / 2,
          backgroundColor: colors["ink-muted"],
          opacity: restingOpacity,
        },
        dotAnimationOf(index, reducedMotion),
      ]}
    />
  );
};

export const TypingBubble = () => {
  const colors = useColors();
  return (
    <Animated.View
      entering={bubbleEntering}
      accessible
      accessibilityLabel="Billy is typing"
      accessibilityLiveRegion="polite"
      style={{
        flexDirection: "row",
        alignItems: "flex-end",
        gap: avatarGap,
        paddingLeft: screenEdgeInset,
        paddingRight: screenEdgeInset,
        paddingTop: tokens.space["space-2"],
      }}
    >
      <Avatar />
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: dotGap,
          height: singleLineBubbleHeight,
          paddingVertical: bubblePaddingVertical,
          paddingHorizontal: tokens.space["space-3"],
          backgroundColor: colors["bubble-billy"],
          borderRadius: tokens.radius["radius-lg"],
        }}
      >
        {Array.from({ length: dotCount }, (_, index) => (
          <TypingDot key={index} index={index} />
        ))}
      </View>
    </Animated.View>
  );
};
