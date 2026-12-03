import type { ReactNode } from "react";
import { Text, View } from "react-native";

import { tokens, useColors } from "../theme/theme";

const { label, caption } = tokens.text;
const hairline = 1;

export const labelStyle = (color: string, weight: "400" | "600" | "700") => ({
  color,
  fontSize: label.size,
  lineHeight: label.lineHeight,
  fontWeight: weight,
});

export const bodyStyle = (color: string, weight: "400" | "600" | "700") => ({
  color,
  fontSize: tokens.text.body.size,
  lineHeight: tokens.text.body.lineHeight,
  fontWeight: weight,
});

const CardSurface = ({
  bare,
  children,
}: {
  bare?: boolean;
  children: ReactNode;
}) => {
  const colors = useColors();
  return (
    <View
      style={{
        padding: bare ? tokens.space["space-3"] : tokens.space["space-4"],
        borderRadius: tokens.radius["radius-lg"],
        borderWidth: hairline,
        borderColor: colors.line,
        backgroundColor: colors["surface-raised"],
      }}
    >
      {children}
    </View>
  );
};

export const LabCard = ({
  title,
  idea,
  bare,
  children,
}: {
  title: string;
  idea: string;
  bare?: boolean;
  children: ReactNode;
}) => {
  const colors = useColors();
  if (bare) {
    return <CardSurface bare>{children}</CardSurface>;
  }
  return (
    <View style={{ gap: tokens.space["space-2"] }}>
      <View style={{ paddingHorizontal: tokens.space["space-1"] }}>
        <Text style={labelStyle(colors.ink, "700")}>{title}</Text>
        <Text
          style={{
            color: colors["ink-muted"],
            fontSize: caption.size,
            lineHeight: label.lineHeight,
          }}
        >
          {idea}
        </Text>
      </View>
      <CardSurface>{children}</CardSurface>
    </View>
  );
};
