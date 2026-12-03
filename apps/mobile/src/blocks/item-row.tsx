import type { ReactNode } from "react";
import { Text, View } from "react-native";

import { detailLineHeight, messageLineHeight } from "../chat/metrics";
import { PressableScale } from "../chat/pressable-scale";
import { bodyStyle, labelStyle } from "../lab/lab-card";
import { tokens, useColors } from "../theme/theme";

export const itemLeadingWidth = 36;
export const itemLeadingHeight = 30;

interface ItemRowProps {
  label: string;
  title: string;
  detail?: string;
  leading?: ReactNode;
  trailing?: ReactNode;
  isDimmed?: boolean;
  isStruck?: boolean;
  leadingWidth?: number | "hug";
  gap?: number;
  onPress?: () => void;
}

const RowBody = ({
  title,
  detail,
  leading,
  trailing,
  isDimmed,
  isStruck,
  leadingWidth = itemLeadingWidth,
  gap = tokens.space["space-3"],
}: Omit<ItemRowProps, "label" | "onPress">) => {
  const colors = useColors();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap,
        paddingVertical: tokens.space["space-1"],
        opacity: isDimmed ? 0.55 : 1,
      }}
    >
      {leading ? (
        <View
          style={{
            width: leadingWidth === "hug" ? undefined : leadingWidth,
            height: itemLeadingHeight,
            alignItems: "flex-start",
            justifyContent: "center",
          }}
        >
          {leading}
        </View>
      ) : null}
      <View style={{ flex: 1 }}>
        <Text
          numberOfLines={1}
          style={{
            ...bodyStyle(colors.ink, "600"),
            lineHeight: messageLineHeight,
            textDecorationLine: isStruck ? "line-through" : "none",
          }}
        >
          {title}
        </Text>
        {detail ? (
          <Text
            numberOfLines={1}
            style={{
              ...labelStyle(colors["ink-muted"], "400"),
              lineHeight: detailLineHeight,
            }}
          >
            {detail}
          </Text>
        ) : null}
      </View>
      {trailing}
    </View>
  );
};

export const ItemRow = ({ label, onPress, ...body }: ItemRowProps) => {
  if (!onPress) {
    return <RowBody {...body} />;
  }
  return (
    <PressableScale label={label} onPress={onPress}>
      <RowBody {...body} />
    </PressableScale>
  );
};
