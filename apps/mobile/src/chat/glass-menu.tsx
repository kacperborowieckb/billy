import { Button, Host, Image, Menu } from "@expo/ui/swift-ui";
import {
  accessibilityLabel,
  buttonStyle,
  frame,
  glassEffect,
} from "@expo/ui/swift-ui/modifiers";
import { isLiquidGlassAvailable } from "expo-glass-effect";
import * as Haptics from "expo-haptics";
import type { SFSymbol } from "expo-symbols";

import { tokens, useColors } from "../theme/theme";
import { GlassSurface } from "./glass-surface";

const touch = tokens.size["size-touch"];

export interface GlassMenuItem {
  label: string;
  systemImage: SFSymbol;
  onPress: () => void;
}

export const GlassMenu = ({
  symbol,
  items,
  label,
  surface = "glass",
}: {
  symbol: SFSymbol;
  label?: string;
  surface?: "glass" | "none";
  items: readonly GlassMenuItem[];
}) => {
  const colors = useColors();
  const hasNativeGlass = isLiquidGlassAvailable();
  const trigger = (
    <Image
      systemName={symbol}
      size={22}
      color={colors.ink}
      modifiers={[
        frame({ width: touch, height: touch }),
        ...(hasNativeGlass && surface === "glass"
          ? [
              glassEffect({
                glass: { variant: "regular", interactive: true },
                shape: "circle",
              }),
            ]
          : []),
      ]}
    />
  );
  const menu = (
    <Host
      ignoreSafeArea="all"
      alignment="center"
      style={{ width: touch, height: touch }}
    >
      <Menu
        label={trigger}
        modifiers={[
          buttonStyle("plain"),
          ...(label === undefined ? [] : [accessibilityLabel(label)]),
        ]}
      >
        {items.map((item) => (
          <Button
            key={item.label}
            label={item.label}
            systemImage={item.systemImage}
            onPress={() => {
              Haptics.selectionAsync();
              item.onPress();
            }}
          />
        ))}
      </Menu>
    </Host>
  );
  if (hasNativeGlass || surface === "none") {
    return menu;
  }
  return (
    <GlassSurface
      style={{ width: touch, height: touch, borderRadius: touch / 2 }}
    >
      {menu}
    </GlassSurface>
  );
};
