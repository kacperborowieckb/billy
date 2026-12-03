import { DatePicker, Host } from "@expo/ui/swift-ui";
import { datePickerStyle } from "@expo/ui/swift-ui/modifiers";
import portrait from "@repo/mascot/assets/portrait.png";
import * as Haptics from "expo-haptics";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useState } from "react";
import { Text, View } from "react-native";

import { ChoiceChips } from "../blocks/choice-chips";
import { ItemRow } from "../blocks/item-row";
import { Section } from "../blocks/section";
import { SourceChip } from "../blocks/source-chip";
import { CheckMark } from "../chat/check-mark";
import { ServiceIcon } from "../chat/service-icons";
import { tokens, useColors } from "../theme/theme";
import { Collapsible } from "./collapsible";
import { LabCard, bodyStyle, labelStyle } from "./lab-card";

const avatar = 26;

export const ItemRowShowcase = () => {
  const colors = useColors();
  const [isDone, setIsDone] = useState(false);
  return (
    <LabCard
      title="Item row and Section"
      idea="One row for every list in the app: leading part, title with one detail line, trailing part. Sections group rows. Brief, Receipt, Notes and connections all become this row."
    >
      <Section title="Day" trailing="Thursday" isFirst>
        <ItemRow
          label="Dentist"
          title="Dentist"
          detail="Harbour Road"
          leading={
            <Text
              style={{
                ...labelStyle(colors["ink-muted"], "600"),
                fontVariant: ["tabular-nums"],
              }}
            >
              10:30
            </Text>
          }
          trailing={
            <SymbolView
              name="chevron.right"
              tintColor={colors["ink-muted"]}
              size={12}
            />
          }
          onPress={() => Haptics.selectionAsync()}
        />
        <ItemRow
          label="Call Mum"
          title="Call Mum"
          detail="Fri, 6:00 pm"
          isDimmed={isDone}
          leading={
            isDone ? (
              <CheckMark color={colors.forest} active size={24} />
            ) : (
              <View
                style={{
                  width: 24,
                  height: 24,
                  borderRadius: 12,
                  borderWidth: 1.5,
                  borderColor: colors["control-line"],
                }}
              />
            )
          }
          onPress={() => setIsDone((value) => !value)}
        />
      </Section>
      <Section title="Connections" trailing="2 connected">
        <ItemRow
          label="Notion"
          title="Notion"
          detail="Read and write"
          leading={
            <ServiceIcon service="notion" size={20} color={colors.ink} />
          }
          trailing={
            <Text style={labelStyle(colors.forest, "700")}>Connected</Text>
          }
        />
        <ItemRow
          label="Gmail"
          title="Gmail"
          detail="Needs you to sign in again"
          leading={<ServiceIcon service="gmail" size={20} color={colors.ink} />}
          trailing={
            <Text style={labelStyle(colors.danger, "700")}>Reconnect</Text>
          }
        />
      </Section>
      <Section title="People">
        <ItemRow
          label="Anna"
          title="Anna"
          detail="Mill Lane"
          leading={
            <Image
              source={portrait}
              accessibilityLabel="Anna"
              style={{
                width: avatar,
                height: avatar,
                borderRadius: avatar / 2,
              }}
            />
          }
          trailing={
            <Text style={labelStyle(colors.forest, "700")}>Message</Text>
          }
        />
      </Section>
    </LabCard>
  );
};

const whenOptions = ["Today", "Tomorrow", "Friday", "Pick a time"] as const;

export const ChoiceShowcase = () => {
  const colors = useColors();
  const [when, setWhen] = useState<string | null>(null);
  const [date, setDate] = useState(() => new Date());
  const picksTime = when === "Pick a time";
  const summary = picksTime
    ? `Reminder: ${date.toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}`
    : `Reminder: ${when ?? "not set"}`;
  return (
    <LabCard
      title="Choice chips"
      idea="Billy's answer to every when, which one and how much. One tap picks. 'Pick a time' opens the native date and time picker."
    >
      <Text
        style={{
          ...bodyStyle(colors.ink, "600"),
          marginBottom: tokens.space["space-2"],
        }}
      >
        When should I remind you to buy the present?
      </Text>
      <ChoiceChips options={whenOptions} value={when} onChange={setWhen} />
      <Collapsible isOpen={picksTime}>
        <View style={{ paddingTop: tokens.space["space-3"] }}>
          <Host matchContents>
            <DatePicker
              selection={date}
              displayedComponents={["date", "hourAndMinute"]}
              onDateChange={setDate}
              modifiers={[datePickerStyle("compact")]}
            />
          </Host>
        </View>
      </Collapsible>
      <Text
        style={{
          ...labelStyle(colors["ink-muted"], "600"),
          marginTop: tokens.space["space-3"],
        }}
      >
        {summary}
      </Text>
    </LabCard>
  );
};

export const SourceShowcase = () => {
  const colors = useColors();
  const router = useRouter();
  const open = (title: string, source: string, body: string) =>
    router.push({ pathname: "/detail", params: { title, source, body } });
  return (
    <LabCard
      title="Source chip"
      idea="Every answer from memory names where it came from. One tap opens the original in a native sheet. The cheapest way to earn trust."
    >
      <Text
        style={{
          ...bodyStyle(colors.ink, "600"),
          marginBottom: tokens.space["space-2"],
        }}
      >
        Tom liked Osteria Nonna, on Mill Lane.
      </Text>
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          gap: tokens.space["space-2"],
        }}
      >
        <SourceChip
          icon={
            <SymbolView name="note.text" tintColor={colors.forest} size={12} />
          }
          text="Your Note, 12 Nov"
          onPress={() =>
            open(
              "Restaurant Tom liked",
              "Your Note, 12 Nov",
              "Tom liked Osteria Nonna on Mill Lane. Good for 6 people. Book a week ahead."
            )
          }
        />
        <SourceChip
          icon={<ServiceIcon service="gmail" size={12} color={colors.forest} />}
          text="Gmail, Tom"
          onPress={() =>
            open(
              "Re: Friday dinner",
              "Gmail, Tom, 11 Nov",
              "Let's go to Osteria Nonna again. The risotto was great."
            )
          }
        />
      </View>
    </LabCard>
  );
};
