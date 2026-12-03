import * as Haptics from "expo-haptics";
import { SymbolView } from "expo-symbols";
import { useState } from "react";
import { Text, View } from "react-native";
import Animated, { FadeOut, LinearTransition } from "react-native-reanimated";

import { PressableScale } from "../chat/pressable-scale";
import {
  quickMilliseconds,
  standardEasing,
  standardMilliseconds,
} from "../theme/motion";
import { tokens, useColors } from "../theme/theme";
import { LabCard, labelStyle } from "./lab-card";

const reflow =
  LinearTransition.duration(standardMilliseconds).easing(standardEasing);
const leaves = FadeOut.duration(quickMilliseconds);

const facts = [
  "Mum's birthday is 3 March",
  "No peanuts",
  "Prefers 24 hour time",
  "Anna lives on Mill Lane",
  "Bus to the dentist",
];

export const MemoryChips = ({ bare }: { bare?: boolean }) => {
  const colors = useColors();
  const [remembered, setRemembered] = useState(facts);

  return (
    <LabCard
      bare={bare}
      title="What Billy remembers"
      idea="Memory you can read and edit. Tap a chip to make Billy forget it. A Tombstone stays behind, so nothing reappears by accident."
    >
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          gap: tokens.space["space-2"],
        }}
      >
        {remembered.map((fact) => (
          <Animated.View key={fact} layout={reflow} exiting={leaves}>
            <PressableScale
              label={`Forget: ${fact}`}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                setRemembered((current) =>
                  current.filter((value) => value !== fact)
                );
              }}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: tokens.space["space-1"],
                paddingVertical: tokens.space["space-2"],
                paddingLeft: tokens.space["space-3"],
                paddingRight: tokens.space["space-2"],
                borderRadius: tokens.radius["radius-pill"],
                backgroundColor: colors["forest-soft"],
              }}
            >
              <Text style={labelStyle(colors["forest-ink"], "600")}>
                {fact}
              </Text>
              <SymbolView
                name="xmark.circle.fill"
                tintColor={colors["ink-muted"]}
                size={14}
              />
            </PressableScale>
          </Animated.View>
        ))}
      </View>
      <Text
        style={{
          ...labelStyle(colors["ink-muted"], "400"),
          marginTop: tokens.space["space-3"],
        }}
      >
        {remembered.length === facts.length
          ? `${facts.length} things`
          : `${remembered.length} things, ${facts.length - remembered.length} forgotten`}
      </Text>
    </LabCard>
  );
};
