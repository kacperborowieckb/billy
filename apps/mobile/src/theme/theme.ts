import theme from "@repo/tokens/theme.json";
import { useColorScheme } from "react-native";

export type ColorName = keyof typeof theme.colors.light;

export const tokens = theme;

export const useColors = () => {
  const scheme = useColorScheme();
  return theme.colors[scheme === "dark" ? "dark" : "light"];
};

interface ShadowLayer {
  x: number;
  y: number;
  blur: number;
  color: string;
}

export const toShadowStyle = (layer: ShadowLayer) => ({
  shadowColor: layer.color,
  shadowOffset: { width: layer.x, height: layer.y },
  shadowRadius: layer.blur / 2,
  shadowOpacity: 1,
});
