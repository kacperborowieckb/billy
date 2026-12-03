import * as Haptics from "expo-haptics";
import { useState } from "react";
import { Text, View } from "react-native";

import { ItemRow } from "../blocks/item-row";
import { PressableScale } from "../chat/pressable-scale";
import { labelStyle } from "../lab/lab-card";
import { tokens, useColors } from "../theme/theme";
import { briefEvents } from "./brief-data";
import type { BriefEvent } from "./brief-data";

const stripInset = tokens.space["space-1"];
const stripRadius = tokens.radius["radius-md"];
const innerRadius = stripRadius - stripInset;
const innerHeight = tokens.text.label.lineHeight + 2 * stripInset;

const innerButton = {
  height: innerHeight,
  alignItems: "center" as const,
  justifyContent: "center" as const,
  paddingHorizontal: tokens.space["space-3"],
  borderRadius: innerRadius,
};

type Decision = "pending" | "moved" | "kept";

const ProposalStrip = ({
  event,
  decision,
  onDecide,
}: {
  event: BriefEvent;
  decision: Decision;
  onDecide: (decision: Decision) => void;
}) => {
  const colors = useColors();
  const { proposal } = event;
  if (!proposal) {
    return null;
  }
  const isPending = decision === "pending";
  const status =
    decision === "moved" ? `Moved to ${proposal.time}` : "Kept at 13:00";
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: stripInset,
        marginBottom: tokens.space["space-1"],
        padding: stripInset,
        paddingLeft: tokens.space["space-3"],
        borderRadius: stripRadius,
        backgroundColor: colors["forest-soft"],
      }}
    >
      <Text
        numberOfLines={1}
        style={{ ...labelStyle(colors["forest-ink"], "600"), flex: 1 }}
      >
        {isPending ? `${proposal.from} asks ${proposal.time}` : status}
      </Text>
      {isPending ? (
        <>
          <PressableScale
            label={`Keep ${event.time}`}
            onPress={() => onDecide("kept")}
            style={innerButton}
          >
            <Text style={labelStyle(colors.forest, "700")}>Keep</Text>
          </PressableScale>
          <PressableScale
            label={`Move to ${proposal.time}`}
            onPress={() => onDecide("moved")}
            style={{ ...innerButton, backgroundColor: colors.forest }}
          >
            <Text style={labelStyle(colors["on-forest"], "700")}>Move</Text>
          </PressableScale>
        </>
      ) : (
        <PressableScale
          label="Undo"
          onPress={() => onDecide("pending")}
          style={innerButton}
        >
          <Text style={labelStyle(colors.forest, "700")}>Undo</Text>
        </PressableScale>
      )}
    </View>
  );
};

const EventRow = ({ event }: { event: BriefEvent }) => {
  const colors = useColors();
  const [decision, setDecision] = useState<Decision>("pending");
  const time =
    decision === "moved" && event.proposal ? event.proposal.time : event.time;

  const decide = (next: Decision) => {
    if (next === "moved") {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } else {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    setDecision(next);
  };

  return (
    <View>
      <ItemRow
        label={event.title}
        title={event.title}
        leadingWidth="hug"
        leading={
          <Text
            style={{
              ...labelStyle(colors["ink-muted"], "600"),
              fontVariant: ["tabular-nums"],
            }}
          >
            {time}
          </Text>
        }
      />
      <ProposalStrip event={event} decision={decision} onDecide={decide} />
    </View>
  );
};

export const BriefEvents = () => (
  <View>
    {briefEvents.map((event) => (
      <EventRow key={event.id} event={event} />
    ))}
  </View>
);
