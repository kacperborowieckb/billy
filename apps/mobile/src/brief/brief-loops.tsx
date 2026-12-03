import * as Haptics from "expo-haptics";
import { useState } from "react";
import { View } from "react-native";

import { ItemRow } from "../blocks/item-row";
import { CheckMark } from "../chat/check-mark";
import { useColors } from "../theme/theme";
import { briefLoops } from "./brief-data";
import type { BriefLoop } from "./brief-data";

const markSize = 24;
const ringSize = 24;

const LoopRow = ({ loop }: { loop: BriefLoop }) => {
  const colors = useColors();
  const [isDone, setIsDone] = useState(false);

  return (
    <ItemRow
      label={isDone ? `Reopen ${loop.title}` : `Mark ${loop.title} as done`}
      title={loop.title}
      detail={loop.note}
      leadingWidth="hug"
      isDimmed={isDone}
      isStruck={isDone}
      leading={
        isDone ? (
          <CheckMark color={colors.forest} active size={markSize} />
        ) : (
          <View
            style={{
              width: ringSize,
              height: ringSize,
              borderRadius: ringSize / 2,
              borderWidth: 1.5,
              borderColor: colors["control-line"],
            }}
          />
        )
      }
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        setIsDone((value) => !value);
      }}
    />
  );
};

export const BriefLoops = () => (
  <View>
    {briefLoops.map((loop) => (
      <LoopRow key={loop.id} loop={loop} />
    ))}
  </View>
);
