import { SymbolView } from "expo-symbols";
import { useEffect } from "react";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";

import { settleSpring } from "../theme/motion";

const arrivingScale = 0.5;
const settledScale = 1;
const defaultMarkSize = 14;

export const CheckMark = ({
  color,
  active,
  size = defaultMarkSize,
}: {
  color: string;
  active: boolean;
  size?: number;
}) => {
  const reducedMotion = useReducedMotion();
  const progress = useSharedValue(0);

  useEffect(() => {
    if (!active) {
      progress.set(0);
      return;
    }
    progress.set(reducedMotion ? 1 : withSpring(1, settleSpring));
  }, [active, reducedMotion, progress]);

  const style = useAnimatedStyle(() => ({
    transform: [
      {
        scale: arrivingScale + (settledScale - arrivingScale) * progress.get(),
      },
    ],
  }));

  return (
    <Animated.View style={style}>
      <SymbolView name="checkmark.circle.fill" tintColor={color} size={size} />
    </Animated.View>
  );
};
