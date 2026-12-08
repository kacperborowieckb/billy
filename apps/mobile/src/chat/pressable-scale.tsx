import { useState } from "react";
import type { ReactNode } from "react";
import { Pressable } from "react-native";
import type { LayoutChangeEvent, StyleProp, ViewStyle } from "react-native";
import {
  createAnimatedComponent,
  useReducedMotion,
} from "react-native-reanimated";
import type { CSSTransitionProperties } from "react-native-reanimated";

import { quickMilliseconds, standardTimingFunction } from "../theme/motion";
import { tokens } from "../theme/theme";

const AnimatedPressable = createAnimatedComponent(Pressable);

const pressedScale = 0.97;

interface PressableScaleProps {
  label: string;
  onPress: () => void;
  onLayout?: (event: LayoutChangeEvent) => void;
  disabled?: boolean;
  checked?: boolean;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}

export const PressableScale = ({
  label,
  onPress,
  onLayout,
  disabled,
  checked,
  style,
  children,
}: PressableScaleProps) => {
  const [pressed, setPressed] = useState(false);
  const reducedMotion = useReducedMotion();
  const scale = pressed && !reducedMotion ? pressedScale : 1;
  const motionStyle: ViewStyle & CSSTransitionProperties = {
    transform: [{ scale }],
    transitionProperty: "transform",
    transitionDuration: `${quickMilliseconds}ms`,
    transitionTimingFunction: standardTimingFunction,
  };
  const slop = tokens.space["space-2"];
  return (
    <AnimatedPressable
      accessibilityRole={checked === undefined ? "button" : "checkbox"}
      accessibilityState={checked === undefined ? undefined : { checked }}
      accessibilityLabel={label}
      disabled={disabled}
      onLayout={onLayout}
      onPress={onPress}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      hitSlop={{ top: slop, bottom: slop }}
      pressRetentionOffset={tokens.space["space-4"]}
      style={[style, motionStyle]}
    >
      {children}
    </AnimatedPressable>
  );
};
