import { SymbolView } from "expo-symbols";
import { Text, View } from "react-native";

import { Section } from "../blocks/section";
import { BriefEvents } from "../brief/brief-events";
import { BriefLoops } from "../brief/brief-loops";
import { tokens, useColors } from "../theme/theme";
import { LabCard, bodyStyle, labelStyle } from "./lab-card";

export const BriefCard = ({ bare }: { bare?: boolean }) => {
  const colors = useColors();
  return (
    <LabCard
      bare={bare}
      title="Daily Brief"
      idea="A basic overview of the day: events, Open Loops you can mark done, and one decision."
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: tokens.space["space-2"],
          marginBottom: tokens.space["space-3"],
        }}
      >
        <SymbolView
          name="cloud.rain.fill"
          tintColor={colors.forest}
          size={18}
        />
        <Text numberOfLines={1} style={bodyStyle(colors.ink, "700")}>
          Thursday
        </Text>
        <Text
          numberOfLines={1}
          style={{ ...bodyStyle(colors["ink-muted"], "400"), flex: 1 }}
        >
          9°, rain after 15:00
        </Text>
      </View>
      <Section title="Today" trailing="1 decision" isFirst>
        <BriefEvents />
      </Section>
      <Section title="Open Loops" trailing="Tap to mark done">
        <BriefLoops />
      </Section>
      <Text
        style={{
          ...labelStyle(colors["ink-muted"], "600"),
          marginTop: tokens.space["space-3"],
        }}
      >
        Quiet Hours until 8:00
      </Text>
    </LabCard>
  );
};
