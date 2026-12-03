import * as Haptics from "expo-haptics";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import type { ReactNode } from "react";
import { Text, View } from "react-native";
import Animated, { FadeInDown, FadeOut } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { GlassSurface } from "../chat/glass-surface";
import { PressableScale } from "../chat/pressable-scale";
import { labelStyle } from "../lab/lab-card";
import {
  quickMilliseconds,
  standardEasing,
  standardMilliseconds,
} from "../theme/motion";
import { tokens, useColors } from "../theme/theme";

const visibleMilliseconds = 4000;
const arrives =
  FadeInDown.duration(standardMilliseconds).easing(standardEasing);
const leaves = FadeOut.duration(quickMilliseconds);

interface ToastRequest {
  id: number;
  message: string;
  onUndo?: () => void;
}

const ToastContext = createContext<
  (message: string, onUndo?: () => void) => void
>(() => null);

export const useToast = () => useContext(ToastContext);

export const ToastProvider = ({ children }: { children: ReactNode }) => {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [toast, setToast] = useState<ToastRequest | null>(null);

  const show = useCallback((message: string, onUndo?: () => void) => {
    setToast({ id: Date.now(), message, onUndo });
  }, []);

  useEffect(() => {
    if (!toast) {
      return;
    }
    const timer = setTimeout(() => setToast(null), visibleMilliseconds);
    return () => clearTimeout(timer);
  }, [toast]);

  return (
    <ToastContext.Provider value={show}>
      <View style={{ flex: 1 }}>
        {children}
        {toast ? (
          <Animated.View
            key={toast.id}
            entering={arrives}
            exiting={leaves}
            style={{
              position: "absolute",
              left: tokens.space["space-4"],
              right: tokens.space["space-4"],
              bottom: insets.bottom + tokens.space["space-4"],
            }}
          >
            <GlassSurface
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: tokens.space["space-3"],
                paddingVertical: tokens.space["space-3"],
                paddingHorizontal: tokens.space["space-4"],
                borderRadius: tokens.radius["radius-pill"],
              }}
            >
              <Text
                numberOfLines={1}
                style={{ ...labelStyle(colors.ink, "600"), flex: 1 }}
              >
                {toast.message}
              </Text>
              {toast.onUndo ? (
                <PressableScale
                  label="Undo"
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    toast.onUndo?.();
                    setToast(null);
                  }}
                >
                  <Text style={labelStyle(colors.forest, "700")}>Undo</Text>
                </PressableScale>
              ) : null}
            </GlassSurface>
          </Animated.View>
        ) : null}
      </View>
    </ToastContext.Provider>
  );
};
