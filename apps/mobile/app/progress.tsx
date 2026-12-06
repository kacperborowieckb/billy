import type { RoutineProgress } from "@repo/contracts/routine-progress";
import { Redirect, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";

import { ChoiceChips } from "../src/blocks/choice-chips";
import { MetricTile } from "../src/blocks/metric-tile";
import { Section } from "../src/blocks/section";
import { useChat } from "../src/chat/chat-provider";
import { bodyStyle } from "../src/lab/lab-card";
import { usePairing } from "../src/pairing/pairing-provider";
import {
  chosenRoutinesOf,
  everyRoutineChoice,
  routineChoicesOf,
  routineStateText,
} from "../src/progress/progress-choices";
import { tokens, useColors } from "../src/theme/theme";

const { space } = tokens;

const RoutineSection = ({
  routine,
  isFirst,
}: {
  routine: RoutineProgress;
  isFirst: boolean;
}) => {
  const colors = useColors();
  const stateText = routineStateText(routine);
  return (
    <Section
      title={routine.name}
      isFirst={isFirst}
      {...(stateText === undefined ? {} : { trailing: stateText })}
    >
      <View style={{ gap: space["space-4"], marginTop: space["space-3"] }}>
        {routine.metrics.length === 0 ? (
          <Text style={bodyStyle(colors["ink-muted"], "400")}>
            No numbers yet.
          </Text>
        ) : (
          routine.metrics.map((metric) => (
            <MetricTile
              key={metric.metricId}
              name={metric.name}
              unit={metric.unit}
              periods={metric.windows}
            />
          ))
        )}
      </View>
    </Section>
  );
};

const NoRoutines = () => {
  const colors = useColors();
  return (
    <Text style={bodyStyle(colors["ink-muted"], "400")}>
      No Routines yet. Ask Billy in the chat to track a habit.
    </Text>
  );
};

const ProgressList = ({
  routines,
}: {
  routines: readonly RoutineProgress[];
}) => {
  const [chosen, setChosen] = useState(everyRoutineChoice);
  if (routines.length === 0) {
    return <NoRoutines />;
  }
  const choices = routineChoicesOf(routines);
  const shown = chosenRoutinesOf(choices, chosen);
  const chosenLabel = choices.some(({ label }) => label === chosen)
    ? chosen
    : everyRoutineChoice;
  return (
    <View style={{ gap: space["space-4"] }}>
      {routines.length > 1 ? (
        <ChoiceChips
          options={choices.map(({ label }) => label)}
          value={chosenLabel}
          onChange={setChosen}
        />
      ) : null}
      <View>
        {shown.map((routine, index) => (
          <RoutineSection
            key={routine.routineId}
            routine={routine}
            isFirst={index === 0}
          />
        ))}
      </View>
    </View>
  );
};

export default function ProgressScreen() {
  const { state } = usePairing();
  const chat = useChat();
  const readProgress = chat?.readProgress;

  useFocusEffect(
    useCallback(() => {
      readProgress?.();
    }, [readProgress])
  );

  if (state.status === "unpaired") {
    return <Redirect href="/connect" />;
  }

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ padding: space["space-4"] }}
    >
      {chat === undefined ? (
        <ActivityIndicator />
      ) : (
        <ProgressList routines={chat.progress} />
      )}
    </ScrollView>
  );
}
