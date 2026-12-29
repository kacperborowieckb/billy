import { Text, View } from "react-native";

import { tokens, useColors } from "../theme/theme";
import { isUndoPending, undoNoticeOf } from "./approval-state";
import type { UndoPresses } from "./approval-state";
import { CardButton } from "./card-button";
import type { ChatMessage } from "./messages";

export interface UndoHandlers {
  readonly presses: UndoPresses;
  readonly onUndo: (itemId: string, receiptItemId: string) => void;
  readonly onWatch: (jobId: string) => void;
}

export const UndoButtons = ({
  message,
  undo,
}: {
  message: ChatMessage;
  undo: UndoHandlers | undefined;
}) => {
  const colors = useColors();
  if (undo === undefined) {
    return null;
  }
  const buttons = message.undoButtons ?? [];
  const notice = undoNoticeOf(undo.presses, message.id);
  if (buttons.length === 0 && notice === undefined) {
    return null;
  }
  return (
    <View
      style={{
        gap: tokens.space["space-2"],
        paddingTop: tokens.space["space-1"],
      }}
    >
      {buttons.map(({ receiptItemId, label, watchedJobId }) => (
        <CardButton
          key={receiptItemId}
          text={label}
          disabled={isUndoPending(undo.presses, receiptItemId)}
          onPress={() =>
            watchedJobId === undefined
              ? undo.onUndo(message.id, receiptItemId)
              : undo.onWatch(watchedJobId)
          }
        />
      ))}
      {notice === undefined ? null : (
        <Text
          style={{
            color: colors["ink-muted"],
            fontSize: tokens.text.caption.size,
            lineHeight: tokens.text.caption.lineHeight,
          }}
        >
          {notice}
        </Text>
      )}
    </View>
  );
};
