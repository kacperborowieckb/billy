import * as Haptics from "expo-haptics";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";

import { PressableScale } from "../chat/pressable-scale";
import { settleSpring } from "../theme/motion";
import { tokens, useColors } from "../theme/theme";
import { LabCard, labelStyle } from "./lab-card";

const hourHeight = 56;
const hours = [12, 13, 14, 15];
const gutter = 44;
const eventHeight = hourHeight * 0.9;
const halfHour = hourHeight / 2;

export const ProposalTimeline = ({ bare }: { bare?: boolean }) => {
  const colors = useColors();
  const reducedMotion = useReducedMotion();
  const [moved, setMoved] = useState(false);
  const shift = useSharedValue(0);

  useEffect(() => {
    const target = moved ? halfHour : 0;
    shift.set(reducedMotion ? target : withSpring(target, settleSpring));
  }, [moved, reducedMotion, shift]);

  const blockStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: shift.get() }],
  }));

  const choose = (shouldMove: boolean) => {
    Haptics.notificationAsync(
      shouldMove
        ? Haptics.NotificationFeedbackType.Success
        : Haptics.NotificationFeedbackType.Warning
    );
    setMoved(shouldMove);
  };

  return (
    <LabCard
      bare={bare}
      title="Proposal on the day"
      idea="A change Billy suggests, drawn on the day itself. Accept it and the event glides to its new time. Undo glides it back."
    >
      <View style={{ height: hourHeight * hours.length }}>
        {hours.map((hour, index) => (
          <View
            key={hour}
            style={{
              position: "absolute",
              top: index * hourHeight,
              left: 0,
              right: 0,
              flexDirection: "row",
              alignItems: "center",
            }}
          >
            <Text
              style={{
                ...labelStyle(colors["ink-muted"], "400"),
                width: gutter,
                fontVariant: ["tabular-nums"],
              }}
            >
              {hour}:00
            </Text>
            <View
              style={{ flex: 1, height: 1, backgroundColor: colors.line }}
            />
          </View>
        ))}
        <View
          style={{
            position: "absolute",
            left: gutter,
            right: 0,
            top: hourHeight + 4 + halfHour,
            height: eventHeight,
            borderRadius: tokens.radius["radius-md"],
            borderWidth: 1.5,
            borderStyle: "dashed",
            borderColor: colors.forest,
            opacity: moved ? 0 : 1,
            justifyContent: "center",
            paddingHorizontal: tokens.space["space-3"],
          }}
        >
          <Text style={labelStyle(colors.forest, "700")}>
            Anna asked: 13:30
          </Text>
        </View>
        <Animated.View
          style={[
            {
              position: "absolute",
              left: gutter,
              right: 0,
              top: hourHeight + 4,
              height: eventHeight,
              borderRadius: tokens.radius["radius-md"],
              backgroundColor: colors.forest,
              justifyContent: "center",
              paddingHorizontal: tokens.space["space-3"],
            },
            blockStyle,
          ]}
        >
          <Text style={labelStyle(colors["on-forest"], "700")}>
            Lunch with Anna
          </Text>
          <Text style={labelStyle(colors["on-forest"], "400")}>
            {moved ? "13:30" : "13:00"}
          </Text>
        </Animated.View>
      </View>
      <View
        style={{
          flexDirection: "row",
          gap: tokens.space["space-1"],
          marginTop: tokens.space["space-3"],
        }}
      >
        <PressableScale
          label="Keep 13:00"
          onPress={() => choose(false)}
          style={{
            flex: 1,
            alignItems: "center",
            paddingVertical: tokens.space["space-2"],
            borderRadius: tokens.radius["radius-md"],
            backgroundColor: colors["forest-soft"],
          }}
        >
          <Text style={labelStyle(colors.forest, "700")}>Keep 13:00</Text>
        </PressableScale>
        <PressableScale
          label="Move to 13:30"
          onPress={() => choose(true)}
          style={{
            flex: 1,
            alignItems: "center",
            paddingVertical: tokens.space["space-2"],
            borderRadius: tokens.radius["radius-md"],
            backgroundColor: colors.forest,
          }}
        >
          <Text style={labelStyle(colors["on-forest"], "700")}>
            Move to 13:30
          </Text>
        </PressableScale>
      </View>
    </LabCard>
  );
};
