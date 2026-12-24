import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useChat } from "../chat/chat-provider";
import { usePairing } from "../pairing/pairing-provider";
import type { PageReading } from "./open-page";
import { pageRequestsOf } from "./page-requests";

type PageRead<View> = (reading: PageReading<View>) => Promise<void>;

export const usePageReading = <View>(opening: View) => {
  const { state } = usePairing();
  const chat = useChat();
  const pairing = state.status === "paired" ? state.pairing : undefined;
  const cache = chat?.pages;
  const revision = chat?.transcript.transcriptRevision;
  const [view, setView] = useState<View>(opening);
  const newestRead = useRef(0);

  const surroundings = useMemo(
    () =>
      pairing === undefined || cache === undefined
        ? undefined
        : { requests: pageRequestsOf(pairing), cache, revision },
    [pairing, cache, revision]
  );

  const stop = useCallback(() => {
    newestRead.current += 1;
  }, []);

  const read = useCallback(
    async (task: PageRead<View>) => {
      if (surroundings === undefined) {
        return;
      }
      stop();
      const thisRead = newestRead.current;
      await task({
        ...surroundings,
        show: (next) => {
          if (newestRead.current === thisRead) {
            setView(next);
          }
        },
      });
    },
    [stop, surroundings]
  );

  useEffect(() => stop, [stop]);

  return { view, setView, read, stop, requests: surroundings?.requests };
};
