import * as Haptics from "expo-haptics";
import { useState } from "react";
import { Text, View } from "react-native";
import type { TextStyle } from "react-native";

import { CheckMark } from "../chat/check-mark";
import { PressableScale } from "../chat/pressable-scale";
import { tokens, useColors } from "../theme/theme";
import { LabCard, bodyStyle, labelStyle } from "./lab-card";

const loops = [
  { id: "present", title: "Buy Sam's present", note: "Dinner is tonight" },
  {
    id: "dentist",
    title: "Book the follow-up",
    note: "Dentist said within 2 weeks",
  },
  { id: "mum", title: "Call Mum", note: "Friday, 6:00 pm" },
] as const;

const circle = 26;

export const OpenLoops = ({ bare }: { bare?: boolean }) => {
  const colors = useColors();
  const [closed, setClosed] = useState<readonly string[]>([]);

  const toggle = (id: string) => {
    const isClosing = !closed.includes(id);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setClosed((current) =>
      isClosing ? [...current, id] : current.filter((value) => value !== id)
    );
  };

  return (
    <LabCard
      bare={bare}
      title="Open Loops"
      idea="Things Billy keeps track of until you close them. Tap the circle to close one. Nothing is lost: tap again to reopen."
    >
      <Text
        style={{
          ...labelStyle(colors["ink-muted"], "600"),
          marginBottom: tokens.space["space-2"],
        }}
      >
        {loops.length - closed.length} open
      </Text>
      {loops.map((loop) => {
        const isClosed = closed.includes(loop.id);
        const strike: TextStyle = {
          textDecorationLine: isClosed ? "line-through" : "none",
        };
        return (
          <PressableScale
            key={loop.id}
            label={`${loop.title}, ${isClosed ? "closed" : "open"}`}
            onPress={() => toggle(loop.id)}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: tokens.space["space-3"],
              paddingVertical: tokens.space["space-2"],
              opacity: isClosed ? 0.5 : 1,
            }}
          >
            <View
              style={{
                width: circle,
                height: circle,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {isClosed ? (
                <CheckMark color={colors.forest} active />
              ) : (
                <View
                  style={{
                    width: circle - 4,
                    height: circle - 4,
                    borderRadius: (circle - 4) / 2,
                    borderWidth: 1.5,
                    borderColor: colors["control-line"],
                  }}
                />
              )}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ ...bodyStyle(colors.ink, "600"), ...strike }}>
                {loop.title}
              </Text>
              <Text style={labelStyle(colors["ink-muted"], "400")}>
                {loop.note}
              </Text>
            </View>
          </PressableScale>
        );
      })}
    </LabCard>
  );
};
