import { SymbolView } from "expo-symbols";
import type { SFSymbol } from "expo-symbols";
import { Pressable } from "react-native";

import { tokens, useColors } from "../theme/theme";
import { GlassSurface } from "./glass-surface";

const touch = tokens.size["size-touch"];

interface RoundButtonProps {
  label: string;
  symbol: SFSymbol;
  onPress?: () => void;
}

export const GlassButton = ({ label, symbol, onPress }: RoundButtonProps) => {
  const colors = useColors();
  return (
    <GlassSurface
      isInteractive
      style={{ width: touch, height: touch, borderRadius: touch / 2 }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onPress}
        style={{ flex: 1, alignItems: "center", justifyContent: "center" }}
      >
        <SymbolView name={symbol} tintColor={colors.ink} size={22} />
      </Pressable>
    </GlassSurface>
  );
};
