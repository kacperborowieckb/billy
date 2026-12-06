import type { ClientFrame } from "@repo/contracts/device-socket";
import type { RoutineProgress } from "@repo/contracts/routine-progress";
import { useCallback, useEffect, useState } from "react";

import type { PhoneCache } from "../chat/phone-cache";

export const useRoutineProgress = (
  cache: PhoneCache | undefined,
  send: (frame: ClientFrame) => boolean
) => {
  const [progress, setProgress] = useState<readonly RoutineProgress[]>([]);

  useEffect(() => {
    setProgress(cache?.opened.progress ?? []);
  }, [cache]);

  const take = useCallback(
    (routines: readonly RoutineProgress[]) => {
      setProgress(routines);
      cache?.keepProgress(routines);
    },
    [cache]
  );

  const read = useCallback(() => send({ _tag: "ReadProgress" }), [send]);

  return { progress, take, read };
};
