import * as Haptics from "expo-haptics";
import { useState } from "react";
import { AccessibilityInfo } from "react-native";

import type { SetAction } from "./messages";

export interface ResolvedAction {
  outcome: string;
  canUndo: boolean;
}

export const useSetItemOutcome = () => {
  const [resolved, setResolved] = useState<ResolvedAction | null>(null);

  const act = (action: SetAction) => {
    if (resolved) {
      return;
    }
    if (action.isPrimary) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } else {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    setResolved({
      outcome: action.outcome,
      canUndo: Boolean(action.canUndo),
    });
    AccessibilityInfo.announceForAccessibility(action.outcome);
  };

  const revert = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setResolved(null);
  };

  return { resolved, act, revert };
};
