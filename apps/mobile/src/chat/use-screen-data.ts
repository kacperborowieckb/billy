import type { ClientFrame } from "@repo/contracts/device-socket";
import type { GrantsFrame, GrantView } from "@repo/contracts/grants";
import type { ProgressFrame } from "@repo/contracts/routine-progress";
import { useCallback, useEffect, useState } from "react";

import { useRoutineProgress } from "../progress/use-routine-progress";
import type { PhoneCache } from "./phone-cache";

export const useScreenData = (
  cache: PhoneCache | undefined,
  send: (frame: ClientFrame) => boolean
) => {
  const routineProgress = useRoutineProgress(cache, send);
  const [grants, setGrants] = useState<readonly GrantView[] | undefined>(
    undefined
  );

  useEffect(() => {
    setGrants(undefined);
  }, [cache]);

  const readGrants = useCallback(() => send({ _tag: "ReadGrants" }), [send]);

  const revokeGrant = useCallback(
    (grantId: string) => send({ _tag: "RevokeGrant", grantId }),
    [send]
  );

  const take = (frame: ProgressFrame | GrantsFrame) => {
    if (frame._tag === "Progress") {
      routineProgress.take(frame.routines);
      return;
    }
    setGrants(frame.grants);
  };

  return {
    take,
    view: {
      progress: routineProgress.progress,
      readProgress: routineProgress.read,
      grants,
      readGrants,
      revokeGrant,
    },
  };
};
