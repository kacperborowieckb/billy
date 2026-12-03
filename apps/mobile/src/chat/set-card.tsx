import * as Haptics from "expo-haptics";
import { SymbolView } from "expo-symbols";
import type { SFSymbol } from "expo-symbols";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { AccessibilityInfo, StyleSheet, Text, View } from "react-native";
import type { ViewStyle } from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import type { CSSTransitionProperties } from "react-native-reanimated";

import {
  quickMilliseconds,
  standardEasing,
  standardMilliseconds,
  standardTimingFunction,
} from "../theme/motion";
import { tokens, useColors } from "../theme/theme";
import { CheckMark } from "./check-mark";
import type { SetAction, SetItem, SetKind } from "./messages";
import { PressableScale } from "./pressable-scale";
import { ServiceIcon } from "./service-icons";
import type { ResolvedAction } from "./use-set-item-outcome";

const { label } = tokens.text;
const hairline = 1;
const blurredRadius = 5;
const sharpRadius = 0;
const undoneText = "Undone";

const kindSymbols: Record<SetKind, SFSymbol> = {
  reminder: "bell.fill",
  note: "note.text",
  schedule: "calendar.badge.clock",
  connection: "link",
  sent: "paperplane.fill",
  forget: "trash.fill",
};

const kindLabels: Record<SetKind, string> = {
  reminder: "Reminder",
  note: "Note saved",
  schedule: "Schedule set",
  connection: "Connected service",
  sent: "Message",
  forget: "Forgotten",
};

const labelText = (color: string, weight: "400" | "600" | "700") => ({
  color,
  fontSize: label.size,
  lineHeight: label.lineHeight,
  fontWeight: weight,
});

const layerTransition = (
  isVisible: boolean
): ViewStyle & CSSTransitionProperties => {
  const milliseconds = isVisible ? standardMilliseconds : quickMilliseconds;
  return {
    transitionProperty: ["opacity", "filter"],
    transitionDuration: [`${milliseconds}ms`, `${milliseconds}ms`],
    transitionTimingFunction: standardTimingFunction,
  };
};

const layerLook = (isVisible: boolean) => ({
  opacity: isVisible ? 1 : 0,
  filter: [{ blur: isVisible ? sharpRadius : blurredRadius }],
});

const useCardColors = () => {
  const colors = useColors();
  return {
    soft: colors["forest-soft"],
    accent: colors.forest,
    onAccent: colors["on-forest"],
    line: colors.line,
    ink: colors.ink,
    muted: colors["ink-muted"],
  };
};

const StatusRow = ({
  icon,
  text,
  textColor,
}: {
  icon: ReactNode;
  text: string;
  textColor: string;
}) => (
  <View
    style={{
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.space["space-2"],
    }}
  >
    {icon}
    <Text numberOfLines={1} style={{ flex: 1, ...labelText(textColor, "600") }}>
      {text}
    </Text>
  </View>
);

const resultTextOf = (
  hasActions: boolean,
  resolved: ResolvedAction | null,
  undone: boolean
) => {
  if (hasActions) {
    return resolved?.outcome ?? null;
  }
  return undone ? undoneText : null;
};

interface FooterProps {
  item: SetItem;
  resolved: ResolvedAction | null;
  onRevert: () => void;
}

export const SetCardFooter = ({ item, resolved, onRevert }: FooterProps) => {
  const { accent, line, ink, muted } = useCardColors();
  const hasActions = Boolean(item.actions?.length);
  const [undone, setUndone] = useState(false);

  const resultText = resultTextOf(hasActions, resolved, undone);
  const [lastResultText, setLastResultText] = useState(resultText);
  useEffect(() => {
    if (resultText) {
      setLastResultText(resultText);
    }
  }, [resultText]);

  const showsResult = resultText !== null;
  const canUndo = hasActions
    ? Boolean(resolved?.canUndo)
    : Boolean(item.canUndo) && !undone;
  const isUndoneNote = !hasActions && undone;

  const undo = () => {
    if (hasActions) {
      onRevert();
      return;
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    AccessibilityInfo.announceForAccessibility(undoneText);
    setUndone(true);
  };

  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: tokens.space["space-3"],
        marginTop: tokens.space["space-2"],
        paddingTop: tokens.space["space-2"],
        borderTopWidth: hairline,
        borderTopColor: line,
      }}
    >
      <View
        accessible
        accessibilityLabel={`${kindLabels[item.kind]}: ${resultText ?? item.detail}`}
        style={{ flex: 1 }}
      >
        <Animated.View
          style={[layerLook(!showsResult), layerTransition(!showsResult)]}
        >
          <StatusRow
            icon={
              item.service ? (
                <ServiceIcon service={item.service} size={16} color={ink} />
              ) : (
                <SymbolView
                  name={kindSymbols[item.kind]}
                  tintColor={accent}
                  size={14}
                />
              )
            }
            text={item.detail}
            textColor={ink}
          />
        </Animated.View>
        <Animated.View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            layerLook(showsResult),
            layerTransition(showsResult),
          ]}
        >
          <StatusRow
            icon={
              isUndoneNote ? (
                <SymbolView
                  name="arrow.uturn.backward"
                  tintColor={muted}
                  size={14}
                />
              ) : (
                <CheckMark color={accent} active={showsResult} />
              )
            }
            text={resultText ?? lastResultText ?? ""}
            textColor={isUndoneNote ? muted : ink}
          />
        </Animated.View>
      </View>
      <Animated.View
        pointerEvents={canUndo ? "auto" : "none"}
        style={[layerLook(canUndo), layerTransition(canUndo)]}
      >
        <PressableScale
          label="Undo"
          onPress={undo}
          disabled={!canUndo}
          style={{ paddingVertical: tokens.space["space-1"] }}
        >
          <Text style={labelText(accent, "700")}>Undo</Text>
        </PressableScale>
      </Animated.View>
    </View>
  );
};

const ActionButton = ({
  action,
  isFirst,
  onAct,
}: {
  action: SetAction;
  isFirst: boolean;
  onAct: (action: SetAction) => void;
}) => {
  const { soft, accent, onAccent } = useCardColors();
  return (
    <PressableScale
      label={action.label}
      onPress={() => onAct(action)}
      style={{
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
        marginLeft: isFirst ? 0 : tokens.space["space-1"],
        paddingVertical: tokens.space["space-2"],
        borderRadius: tokens.radius["radius-md"],
        backgroundColor: action.isPrimary ? accent : soft,
      }}
    >
      <Text
        numberOfLines={1}
        style={labelText(action.isPrimary ? onAccent : accent, "700")}
      >
        {action.label}
      </Text>
    </PressableScale>
  );
};

export const SetCardButtons = ({
  item,
  isOpen,
  onAct,
}: {
  item: SetItem;
  isOpen: boolean;
  onAct: (action: SetAction) => void;
}) => {
  const reducedMotion = useReducedMotion();
  const [naturalHeight, setNaturalHeight] = useState<number | null>(null);
  const openness = useSharedValue(1);

  useEffect(() => {
    const target = isOpen ? 1 : 0;
    const milliseconds = isOpen ? standardMilliseconds : quickMilliseconds;
    openness.set(
      reducedMotion
        ? target
        : withTiming(target, {
            duration: milliseconds,
            easing: standardEasing,
          })
    );
  }, [isOpen, reducedMotion, openness]);

  const style = useAnimatedStyle(() => ({
    opacity: openness.get(),
    filter: [{ blur: (1 - openness.get()) * blurredRadius }],
    ...(naturalHeight === null
      ? {}
      : { height: naturalHeight * openness.get() }),
  }));

  return (
    <Animated.View
      pointerEvents={isOpen ? "auto" : "none"}
      accessibilityElementsHidden={!isOpen}
      style={[{ overflow: "hidden" }, style]}
    >
      <View
        onLayout={(event) => setNaturalHeight(event.nativeEvent.layout.height)}
        style={{ flexDirection: "row", paddingTop: tokens.space["space-1"] }}
      >
        {item.actions?.map((action, index) => (
          <ActionButton
            key={action.label}
            action={action}
            isFirst={index === 0}
            onAct={onAct}
          />
        ))}
      </View>
    </Animated.View>
  );
};
