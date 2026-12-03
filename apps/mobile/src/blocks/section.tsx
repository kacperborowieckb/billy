import type { ReactNode } from "react";
import { Text, View } from "react-native";

import { labelStyle } from "../lab/lab-card";
import { tokens, useColors } from "../theme/theme";

export const Section = ({
  title,
  trailing,
  isFirst,
  children,
}: {
  title: string;
  trailing?: string;
  isFirst?: boolean;
  children: ReactNode;
}) => {
  const colors = useColors();
  return (
    <View
      style={{
        marginTop: isFirst ? 0 : tokens.space["space-2"],
        paddingTop: isFirst ? 0 : tokens.space["space-2"],
        borderTopWidth: isFirst ? 0 : 1,
        borderTopColor: colors.line,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          justifyContent: "space-between",
          alignItems: "baseline",
        }}
      >
        <Text style={labelStyle(colors.ink, "700")}>{title}</Text>
        {trailing ? (
          <Text style={labelStyle(colors["ink-muted"], "600")}>{trailing}</Text>
        ) : null}
      </View>
      {children}
    </View>
  );
};
