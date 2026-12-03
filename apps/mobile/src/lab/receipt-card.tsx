import * as Haptics from "expo-haptics";
import { SymbolView } from "expo-symbols";
import { useState } from "react";
import type { ReactNode } from "react";
import { Text, View } from "react-native";
import type { ViewStyle } from "react-native";
import Animated, { useReducedMotion } from "react-native-reanimated";
import type { CSSTransitionProperties } from "react-native-reanimated";

import { detailLineHeight, messageLineHeight } from "../chat/metrics";
import { PressableScale } from "../chat/pressable-scale";
import {
  quickMilliseconds,
  standardMilliseconds,
  standardTimingFunction,
} from "../theme/motion";
import { tokens, useColors } from "../theme/theme";
import { Collapsible } from "./collapsible";
import { LabCard, bodyStyle, labelStyle } from "./lab-card";

const chevronTransition: ViewStyle & CSSTransitionProperties = {
  transitionProperty: "transform",
  transitionDuration: `${quickMilliseconds}ms`,
  transitionTimingFunction: standardTimingFunction,
};

const staggerDelays = [0, 50, 110];
const arrivalOffset = tokens.space["space-2"];
const arrivalBlur = 4;
const transitioned = ["opacity", "transform", "filter"] as const;

const ms = (value: number): `${number}ms` => `${value}ms`;

const StaggeredRow = ({
  isOpen,
  index,
  children,
}: {
  isOpen: boolean;
  index: number;
  children: ReactNode;
}) => {
  const reducedMotion = useReducedMotion();
  const isSettled = isOpen || reducedMotion;
  const milliseconds = isOpen ? standardMilliseconds : quickMilliseconds;
  const delay = isOpen && !reducedMotion ? (staggerDelays[index] ?? 0) : 0;
  const style: ViewStyle & CSSTransitionProperties = {
    opacity: isOpen ? 1 : 0,
    transform: [{ translateY: isSettled ? 0 : arrivalOffset }],
    filter: [{ blur: isSettled ? 0 : arrivalBlur }],
    transitionProperty: [...transitioned],
    transitionDuration: transitioned.map(() => ms(milliseconds)),
    transitionDelay: transitioned.map(() => ms(delay)),
    transitionTimingFunction: standardTimingFunction,
  };
  return <Animated.View style={style}>{children}</Animated.View>;
};

const steps = [
  {
    id: "read",
    title: "Read your calendar",
    note: "Google Calendar, read only",
    canUndo: false,
  },
  {
    id: "note",
    title: "Saved a Note",
    note: "Anna's flat, 14 Mill Lane",
    canUndo: true,
  },
  {
    id: "reminder",
    title: "Set a Reminder",
    note: "Call Mum, Fri 6:00 pm",
    canUndo: true,
  },
] as const;

export const ReceiptCard = ({ bare }: { bare?: boolean }) => {
  const colors = useColors();
  const [isOpen, setIsOpen] = useState(false);
  const [undone, setUndone] = useState<readonly string[]>([]);

  return (
    <LabCard
      bare={bare}
      title="Receipt"
      idea="Everything Billy did for one message, one tap away. Each change can be undone on its own."
    >
      <PressableScale
        label="What Billy did"
        onPress={() => {
          Haptics.selectionAsync();
          setIsOpen((value) => !value);
        }}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: tokens.space["space-2"],
        }}
      >
        <SymbolView
          name="checkmark.seal.fill"
          tintColor={colors.forest}
          size={18}
        />
        <Text
          numberOfLines={1}
          style={{ ...bodyStyle(colors.ink, "700"), flex: 1 }}
        >
          Billy did 3 things
        </Text>
        <Animated.View
          style={[
            { transform: [{ rotate: isOpen ? "180deg" : "0deg" }] },
            chevronTransition,
          ]}
        >
          <SymbolView
            name="chevron.down"
            tintColor={colors["ink-muted"]}
            size={14}
          />
        </Animated.View>
      </PressableScale>
      <Collapsible isOpen={isOpen}>
        {steps.map((step, index) => {
          const isUndone = undone.includes(step.id);
          return (
            <StaggeredRow key={step.id} isOpen={isOpen} index={index}>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: tokens.space["space-3"],
                  paddingTop: tokens.space["space-3"],
                  opacity: isUndone ? 0.5 : 1,
                }}
              >
                <View style={{ flex: 1 }}>
                  <Text
                    numberOfLines={1}
                    style={{
                      ...bodyStyle(colors.ink, "600"),
                      lineHeight: messageLineHeight,
                    }}
                  >
                    {isUndone ? "Undone" : step.title}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={{
                      ...labelStyle(colors["ink-muted"], "400"),
                      lineHeight: detailLineHeight,
                    }}
                  >
                    {step.note}
                  </Text>
                </View>
                {step.canUndo && !isUndone ? (
                  <PressableScale
                    label={`Undo ${step.title}`}
                    onPress={() => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                      setUndone((current) => [...current, step.id]);
                    }}
                  >
                    <Text style={labelStyle(colors.forest, "700")}>Undo</Text>
                  </PressableScale>
                ) : null}
              </View>
            </StaggeredRow>
          );
        })}
      </Collapsible>
    </LabCard>
  );
};
