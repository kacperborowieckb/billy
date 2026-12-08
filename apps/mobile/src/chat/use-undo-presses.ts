import type { ClientFrame } from "@repo/contracts/device-socket";
import type { ClientMessageId } from "@repo/contracts/transcript";
import { useRef, useState } from "react";

import {
  noUndoPresses,
  unstoredPresses,
  withPressAnswered,
  withPressStored,
  withUndoPress,
} from "./approval-state";
import type { NewUndoPress, UndoPresses } from "./approval-state";

export const useUndoPresses = (
  send: (frame: ClientFrame) => unknown,
  newPressId: () => ClientMessageId
) => {
  const [presses, setPresses] = useState<UndoPresses>(noUndoPresses);
  const current = useRef<UndoPresses>(noUndoPresses);

  const update = (change: (shown: UndoPresses) => UndoPresses) => {
    current.current = change(current.current);
    setPresses(current.current);
  };

  const sendPress = ({ pressId, itemId, receiptItemId }: NewUndoPress) => {
    send({ _tag: "PressUndo", pressId, itemId, receiptItemId });
  };

  return {
    presses,
    press: (itemId: string, receiptItemId: string) => {
      const press = { pressId: newPressId(), itemId, receiptItemId };
      update((shown) => withUndoPress(shown, press));
      sendPress(press);
    },
    sendUnstored: () => {
      for (const press of unstoredPresses(current.current)) {
        sendPress(press);
      }
    },
    markStored: (pressId: string) =>
      update((shown) => withPressStored(shown, pressId)),
    markAnswered: (pressId: string, notice: string | undefined) =>
      update((shown) => withPressAnswered(shown, pressId, notice)),
  };
};
