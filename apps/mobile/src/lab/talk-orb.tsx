import portrait from "@repo/mascot/assets/portrait.png";
import * as Haptics from "expo-haptics";
import { Image } from "expo-image";
import { useState } from "react";
import { Text, View } from "react-native";
import Animated, { useReducedMotion } from "react-native-reanimated";
import type { CSSAnimationProperties } from "react-native-reanimated";

import { PressableScale } from "../chat/pressable-scale";
import { tokens, useColors } from "../theme/theme";
import { LabCard, bodyStyle, labelStyle } from "./lab-card";

const orb = 96;
const faceSize = 72;

const ring = (delayMilliseconds: number): CSSAnimationProperties => ({
  animationName: {
    from: { opacity: 0.35, transform: [{ scale: 1 }] },
    to: { opacity: 0, transform: [{ scale: 1.7 }] },
  },
  animationDuration: "2400ms",
  animationDelay: `${delayMilliseconds}ms`,
  animationIterationCount: "infinite",
  animationTimingFunction: "ease-out",
});

const breathe: CSSAnimationProperties = {
  animationName: {
    from: { transform: [{ scale: 1 }] },
    to: { transform: [{ scale: 1.06 }] },
  },
  animationDuration: "3200ms",
  animationIterationCount: "infinite",
  animationDirection: "alternate",
  animationTimingFunction: "ease-in-out",
};

export const TalkOrb = ({ bare }: { bare?: boolean }) => {
  const colors = useColors();
  const reducedMotion = useReducedMotion();
  const [isListening, setIsListening] = useState(false);
  const moves = isListening && !reducedMotion;

  return (
    <LabCard
      bare={bare}
      title="Talk to Billy"
      idea="A voice mode that is a face, not a screen of controls. Billy breathes while idle. Tap to talk and rings leave him as he listens."
    >
      <View style={{ alignItems: "center", gap: tokens.space["space-3"] }}>
        <PressableScale
          label={isListening ? "Stop listening" : "Talk to Billy"}
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            setIsListening((value) => !value);
          }}
          style={{
            width: orb * 1.8,
            height: orb * 1.8,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {moves
            ? [0, 800, 1600].map((delay) => (
                <Animated.View
                  key={delay}
                  style={[
                    {
                      position: "absolute",
                      width: orb,
                      height: orb,
                      borderRadius: orb / 2,
                      backgroundColor: colors.forest,
                    },
                    ring(delay),
                  ]}
                />
              ))
            : null}
          <Animated.View
            style={[
              {
                width: orb,
                height: orb,
                borderRadius: orb / 2,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: isListening
                  ? colors.forest
                  : colors["forest-soft"],
              },
              reducedMotion ? null : breathe,
            ]}
          >
            <Image
              source={portrait}
              accessibilityLabel="Billy the Beaver"
              style={{
                width: faceSize,
                height: faceSize,
                borderRadius: faceSize / 2,
              }}
            />
          </Animated.View>
        </PressableScale>
        <Text style={bodyStyle(colors.ink, "700")}>
          {isListening ? "Listening" : "Tap to talk"}
        </Text>
        <Text style={labelStyle(colors["ink-muted"], "400")}>
          {isListening
            ? "Say what you need. Tap again to stop."
            : "Hands free, like a call with a friend."}
        </Text>
      </View>
    </LabCard>
  );
};
