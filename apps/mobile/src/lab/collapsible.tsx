import { useEffect } from "react";
import type { ReactNode } from "react";
import { View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import {
  quickMilliseconds,
  standardEasing,
  standardMilliseconds,
} from "../theme/motion";

export const Collapsible = ({
  isOpen,
  children,
}: {
  isOpen: boolean;
  children: ReactNode;
}) => {
  const reducedMotion = useReducedMotion();
  const naturalHeight = useSharedValue(0);
  const openness = useSharedValue(isOpen ? 1 : 0);

  useEffect(() => {
    const target = isOpen ? 1 : 0;
    const milliseconds = isOpen ? standardMilliseconds : quickMilliseconds;
    openness.set(
      reducedMotion
        ? target
        : withTiming(target, { duration: milliseconds, easing: standardEasing })
    );
  }, [isOpen, reducedMotion, openness]);

  const style = useAnimatedStyle(() => ({
    height: naturalHeight.get() * openness.get(),
    opacity: openness.get(),
  }));

  return (
    <Animated.View
      pointerEvents={isOpen ? "auto" : "none"}
      accessibilityElementsHidden={!isOpen}
      style={[{ overflow: "hidden" }, style]}
    >
      <View
        onLayout={(event) => naturalHeight.set(event.nativeEvent.layout.height)}
        style={{ position: "absolute", left: 0, right: 0, top: 0 }}
      >
        {children}
      </View>
    </Animated.View>
  );
};
