import { View } from "react-native";

import { TalkOrb } from "../src/lab/talk-orb";
import { tokens, useColors } from "../src/theme/theme";

export default function TalkScreen() {
  const colors = useColors();
  return (
    <View
      style={{
        flex: 1,
        justifyContent: "center",
        padding: tokens.space["space-4"],
        backgroundColor: colors.surface,
      }}
    >
      <TalkOrb bare />
    </View>
  );
}
