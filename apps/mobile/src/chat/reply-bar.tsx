import { SymbolView } from "expo-symbols";
import { Pressable, View } from "react-native";

import { tokens, useColors } from "../theme/theme";
import { MessageQuoteView, senderNameOf } from "./message-quote";
import type { ReplyTarget } from "./messages";
import { screenEdgeInset } from "./metrics";

export const ReplyBar = ({
  target,
  onCancel,
}: {
  target: ReplyTarget;
  onCancel: () => void;
}) => {
  const colors = useColors();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: tokens.space["space-2"],
        marginHorizontal: screenEdgeInset,
        marginBottom: tokens.space["space-2"],
        paddingVertical: tokens.space["space-2"],
        paddingLeft: tokens.space["space-3"],
        borderRadius: tokens.radius["radius-md"],
        backgroundColor: colors["surface-raised"],
      }}
    >
      <View
        accessible
        accessibilityLabel={`Replying to ${senderNameOf(target.quote)}: ${target.quote.text}`}
        style={{ flex: 1 }}
      >
        <MessageQuoteView
          quote={target.quote}
          ink={colors["ink-muted"]}
          accent={colors.forest}
        />
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Cancel reply"
        onPress={onCancel}
        style={{
          width: tokens.size["size-touch"],
          height: tokens.size["size-touch"],
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <SymbolView
          name="xmark.circle.fill"
          tintColor={colors["ink-muted"]}
          size={20}
        />
      </Pressable>
    </View>
  );
};
