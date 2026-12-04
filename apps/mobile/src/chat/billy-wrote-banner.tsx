import { useEffect } from "react";
import { Text } from "react-native";
import Animated, { FadeInUp, FadeOut } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { bodyStyle, labelStyle } from "../lab/lab-card";
import {
  quickMilliseconds,
  standardEasing,
  standardMilliseconds,
} from "../theme/motion";
import { tokens, useColors } from "../theme/theme";
import { GlassSurface } from "./glass-surface";
import { PressableScale } from "./pressable-scale";
import type { BillyTextItem } from "./transcript-state";

const visibleMilliseconds = 5000;
const arrives = FadeInUp.duration(standardMilliseconds).easing(standardEasing);
const leaves = FadeOut.duration(quickMilliseconds);

export const BillyWroteBanner = ({
  message,
  onOpen,
  onHide,
}: {
  message: BillyTextItem;
  onOpen: () => void;
  onHide: () => void;
}) => {
  const colors = useColors();
  const insets = useSafeAreaInsets();

  useEffect(() => {
    const timer = setTimeout(onHide, visibleMilliseconds);
    return () => clearTimeout(timer);
  }, [message, onHide]);

  return (
    <Animated.View
      key={message.itemId}
      entering={arrives}
      exiting={leaves}
      accessibilityLiveRegion="polite"
      style={{
        position: "absolute",
        top: insets.top + tokens.space["space-2"],
        left: tokens.space["space-4"],
        right: tokens.space["space-4"],
      }}
    >
      <PressableScale label={`Billy wrote: ${message.text}`} onPress={onOpen}>
        <GlassSurface
          style={{
            gap: tokens.space["space-1"],
            paddingVertical: tokens.space["space-3"],
            paddingHorizontal: tokens.space["space-4"],
            borderRadius: tokens.radius["radius-lg"],
          }}
        >
          <Text style={labelStyle(colors.forest, "700")}>Billy wrote</Text>
          <Text numberOfLines={2} style={bodyStyle(colors.ink, "400")}>
            {message.text}
          </Text>
        </GlassSurface>
      </PressableScale>
    </Animated.View>
  );
};
