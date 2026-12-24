import type { DeviceId } from "@repo/contracts/pairing";
import { createContext, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";

import type { ReplyTarget } from "./messages";

type ReplyTargetState = readonly [
  target: ReplyTarget | undefined,
  setTarget: (target: ReplyTarget | undefined) => void,
];

const ReplyTargetContext = createContext<ReplyTargetState>([
  undefined,
  () => null,
]);

export const useReplyTarget = () => useContext(ReplyTargetContext);

export const ReplyTargetProvider = ({
  deviceId,
  children,
}: {
  deviceId: DeviceId | undefined;
  children: ReactNode;
}) => {
  const state = useState<ReplyTarget>();
  const [, setTarget] = state;
  useEffect(() => setTarget(undefined), [deviceId, setTarget]);
  return (
    <ReplyTargetContext.Provider value={state}>
      {children}
    </ReplyTargetContext.Provider>
  );
};
