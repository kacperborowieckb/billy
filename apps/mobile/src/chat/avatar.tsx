import portrait from "@repo/mascot/assets/portrait.png";
import { Image } from "expo-image";
import { View } from "react-native";

import { useColors } from "../theme/theme";
import { singleLineBubbleHeight } from "./metrics";

export const Avatar = () => {
  const colors = useColors();
  const size = singleLineBubbleHeight;
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        overflow: "hidden",
        backgroundColor: colors["avatar-ground"],
      }}
    >
      <Image
        source={portrait}
        style={{ width: size, height: size }}
        accessibilityLabel="Billy the Beaver"
      />
    </View>
  );
};
