import { Host, Stepper, Toggle } from "@expo/ui/swift-ui";
import * as Haptics from "expo-haptics";
import { useState } from "react";
import { Text, View } from "react-native";

import { ChoiceChips } from "../blocks/choice-chips";
import { MetricTile } from "../blocks/metric-tile";
import type { MetricPeriod } from "../blocks/metric-tile";
import { useToast } from "../blocks/toast";
import { CheckMark } from "../chat/check-mark";
import { PressableScale } from "../chat/pressable-scale";
import { ServiceIcon } from "../chat/service-icons";
import { tokens, useColors } from "../theme/theme";
import { Collapsible } from "./collapsible";
import { LabCard, bodyStyle, labelStyle } from "./lab-card";

const rpeOptions = ["1", "2", "3", "4", "5"] as const;
const weeklyWeights = [63.8, 63.5, 63.6, 63.2, 63, 62.8, 62.5];
const monthlyWeights = [
  65.1, 65, 64.8, 64.9, 64.6, 64.5, 64.4, 64.2, 64.3, 64, 63.9, 63.8, 63.9,
  63.7, 63.6, 63.5, 63.6, 63.4, 63.3, 63.2, 63.3, 63.1, 63, 63, 62.9, 62.8,
  62.8, 62.7, 62.6, 62.5,
];
const weightPeriods: readonly MetricPeriod[] = [
  { label: "7D", values: weeklyWeights, delta: "-1.3 kg this week" },
  { label: "30D", values: monthlyWeights, delta: "-2.6 kg this month" },
];

const FormRow = ({ children }: { children: React.ReactNode }) => (
  <Host matchContents={{ vertical: true }} style={{ width: "100%" }}>
    {children}
  </Host>
);

export const AskShowcase = () => {
  const colors = useColors();
  const [weight, setWeight] = useState(60);
  const [reps, setReps] = useState(8);
  const [isWarmUp, setIsWarmUp] = useState(false);
  const [rpe, setRpe] = useState<string | null>("3");
  const [isSaved, setIsSaved] = useState(false);

  return (
    <LabCard
      title="Ask card"
      idea="Billy asks for missing values with native controls. This is the base of every Workflow: log a set, mark a habit, record a weight."
    >
      <Text
        style={{
          ...bodyStyle(colors.ink, "700"),
          marginBottom: tokens.space["space-2"],
        }}
      >
        Log a set: Bench press
      </Text>
      <Collapsible isOpen={!isSaved}>
        <FormRow>
          <Stepper
            label={`Weight ${weight} kg`}
            value={weight}
            step={2.5}
            min={0}
            max={300}
            onValueChange={setWeight}
          />
        </FormRow>
        <FormRow>
          <Stepper
            label={`Reps ${reps}`}
            value={reps}
            step={1}
            min={1}
            max={50}
            onValueChange={setReps}
          />
        </FormRow>
        <FormRow>
          <Toggle
            label="Warm-up set"
            isOn={isWarmUp}
            onIsOnChange={setIsWarmUp}
          />
        </FormRow>
        <Text
          style={{
            ...labelStyle(colors["ink-muted"], "600"),
            marginVertical: tokens.space["space-2"],
          }}
        >
          How hard was it? (1 easy, 5 maximum)
        </Text>
        <ChoiceChips options={rpeOptions} value={rpe} onChange={setRpe} />
        <PressableScale
          label="Save set"
          onPress={() => {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            setIsSaved(true);
          }}
          style={{
            alignItems: "center",
            marginTop: tokens.space["space-3"],
            paddingVertical: tokens.space["space-2"],
            borderRadius: tokens.radius["radius-md"],
            backgroundColor: colors.forest,
          }}
        >
          <Text style={labelStyle(colors["on-forest"], "700")}>Save set</Text>
        </PressableScale>
      </Collapsible>
      {isSaved ? (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: tokens.space["space-2"],
          }}
        >
          <CheckMark color={colors.forest} active size={20} />
          <Text
            numberOfLines={1}
            style={{ ...labelStyle(colors.ink, "600"), flex: 1 }}
          >
            {`Logged ${weight} kg x ${reps}`}
          </Text>
          <PressableScale label="Undo" onPress={() => setIsSaved(false)}>
            <Text style={labelStyle(colors.forest, "700")}>Undo</Text>
          </PressableScale>
        </View>
      ) : null}
    </LabCard>
  );
};

type PreviewResult = "open" | "approved" | "rejected";

export const PreviewShowcase = () => {
  const colors = useColors();
  const [isExpanded, setIsExpanded] = useState(false);
  const [result, setResult] = useState<PreviewResult>("open");

  const decide = (next: PreviewResult) => {
    if (next === "approved") {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } else {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    setResult(next);
  };

  return (
    <LabCard
      title="Preview before action"
      idea="Billy shows exactly what it will do before it does it. Approval is the only way forward. The result says if it can be undone."
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: tokens.space["space-2"],
        }}
      >
        <ServiceIcon service="gmail" size={18} color={colors.ink} />
        <Text style={{ ...bodyStyle(colors.ink, "700"), flex: 1 }}>
          Send this email?
        </Text>
      </View>
      <Text
        numberOfLines={1}
        style={{
          ...labelStyle(colors["ink-muted"], "600"),
          marginTop: tokens.space["space-2"],
        }}
      >
        To Sam, Dinner moved to 8 pm
      </Text>
      <Text
        numberOfLines={isExpanded ? undefined : 1}
        style={{
          ...bodyStyle(colors.ink, "400"),
          marginTop: tokens.space["space-1"],
        }}
      >
        Hi Sam, 8 pm works for me. I will bring the present. See you there.
      </Text>
      <PressableScale
        label={isExpanded ? "Show less" : "Show all"}
        onPress={() => setIsExpanded((value) => !value)}
        style={{
          alignSelf: "flex-start",
          paddingVertical: tokens.space["space-1"],
        }}
      >
        <Text style={labelStyle(colors.forest, "700")}>
          {isExpanded ? "Show less" : "Show all"}
        </Text>
      </PressableScale>
      {result === "open" ? (
        <View
          style={{
            flexDirection: "row",
            gap: tokens.space["space-1"],
            marginTop: tokens.space["space-2"],
          }}
        >
          <PressableScale
            label="Reject"
            onPress={() => decide("rejected")}
            style={{
              flex: 1,
              alignItems: "center",
              paddingVertical: tokens.space["space-2"],
              borderRadius: tokens.radius["radius-md"],
              backgroundColor: colors["forest-soft"],
            }}
          >
            <Text style={labelStyle(colors.forest, "700")}>Reject</Text>
          </PressableScale>
          <PressableScale
            label="Approve"
            onPress={() => decide("approved")}
            style={{
              flex: 1,
              alignItems: "center",
              paddingVertical: tokens.space["space-2"],
              borderRadius: tokens.radius["radius-md"],
              backgroundColor: colors.forest,
            }}
          >
            <Text style={labelStyle(colors["on-forest"], "700")}>Approve</Text>
          </PressableScale>
        </View>
      ) : (
        <Text
          style={{
            ...labelStyle(
              result === "approved" ? colors.forest : colors["ink-muted"],
              "700"
            ),
            marginTop: tokens.space["space-2"],
          }}
        >
          {result === "approved" ? "Sent. This cannot be undone." : "Not sent."}
        </Text>
      )}
    </LabCard>
  );
};

export const MetricShowcase = () => (
  <LabCard
    title="Metric tile"
    idea="One number, one trend, one period switch. Workflows answer with real numbers. The same tile can feed a widget."
  >
    <MetricTile name="Weight" unit="kg" periods={weightPeriods} />
  </LabCard>
);

export const ToastShowcase = () => {
  const colors = useColors();
  const showToast = useToast();
  return (
    <LabCard
      title="Undo toast"
      idea="One place for 'Undone' when the original message is off screen. It rises from the bottom and leaves after four seconds."
    >
      <PressableScale
        label="Delete the Reminder"
        onPress={() => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
          showToast("Reminder deleted", () => showToast("Reminder restored"));
        }}
        style={{
          alignItems: "center",
          paddingVertical: tokens.space["space-2"],
          borderRadius: tokens.radius["radius-md"],
          backgroundColor: colors["forest-soft"],
        }}
      >
        <Text style={labelStyle(colors.forest, "700")}>
          Delete the Reminder
        </Text>
      </PressableScale>
    </LabCard>
  );
};
