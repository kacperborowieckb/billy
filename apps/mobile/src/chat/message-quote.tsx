import { Text, View } from "react-native";

import { tokens } from "../theme/theme";
import type { MessageQuote } from "./messages";

const { label } = tokens.text;
const { caption } = tokens.text;
const quoteBarWidth = 3;

export const senderNameOf = (quote: MessageQuote) =>
  quote.sender === "billy" ? "Billy" : "You";

export const MessageQuoteView = ({
  quote,
  ink,
  accent,
}: {
  quote: MessageQuote;
  ink: string;
  accent: string;
}) => (
  <View
    style={{
      flexDirection: "row",
      gap: tokens.space["space-2"],
      marginBottom: tokens.space["space-1"],
    }}
  >
    <View
      style={{
        width: quoteBarWidth,
        borderRadius: quoteBarWidth / 2,
        backgroundColor: accent,
      }}
    />
    <View style={{ flexShrink: 1 }}>
      <Text
        style={{
          color: accent,
          fontSize: label.size,
          lineHeight: label.lineHeight,
          fontWeight: "600",
        }}
      >
        {senderNameOf(quote)}
      </Text>
      <Text
        numberOfLines={2}
        style={{
          color: ink,
          fontSize: caption.size,
          lineHeight: caption.lineHeight,
        }}
      >
        {quote.text}
      </Text>
    </View>
  </View>
);
