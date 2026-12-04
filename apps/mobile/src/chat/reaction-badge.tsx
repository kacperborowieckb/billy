import { Text, View } from "react-native";

import { tokens, useColors } from "../theme/theme";

const badgeOverlap = tokens.space["space-3"];

export const reactionBadgeSpace = badgeOverlap;

export const ReactionBadge = ({
  emoji,
  isBilly,
}: {
  emoji: string;
  isBilly: boolean;
}) => {
  const colors = useColors();
  return (
    <View
      style={{
        position: "absolute",
        bottom: -badgeOverlap,
        ...(isBilly
          ? { right: -tokens.space["space-1"] }
          : { left: -tokens.space["space-1"] }),
        paddingHorizontal: tokens.space["space-1"],
        borderRadius: tokens.radius["radius-pill"],
        backgroundColor: colors["surface-raised"],
        borderWidth: 1,
        borderColor: colors.line,
      }}
    >
      <Text style={{ fontSize: tokens.text.body.size }}>{emoji}</Text>
    </View>
  );
};
