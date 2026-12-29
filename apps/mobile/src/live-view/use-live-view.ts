import { startLiveWatch } from "@repo/billy-page/live-watch";
import type { LiveWatch } from "@repo/billy-page/live-watch";
import type { Pairing } from "@repo/contracts/device-socket";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";

import { liveRequestsOf } from "./live-requests";
import { liveScreenOf, openingScreen } from "./live-screen-state";

const refusedWords = "This view does not open on this iPhone.";

export const useLiveView = (pairing: Pairing, jobId: string) => {
  const [screen, setScreen] = useState(openingScreen);
  const watch = useRef<LiveWatch | undefined>(undefined);

  useEffect(() => {
    setScreen(openingScreen);
    const started = startLiveWatch({
      screen: liveScreenOf((part) =>
        setScreen((shown) => ({ ...shown, ...part }))
      ),
      requests: liveRequestsOf(pairing, jobId),
      refusedWords,
    });
    watch.current = started;
    const appState = AppState.addEventListener("change", (state) => {
      started.setVisible(state === "active");
    });
    return () => {
      appState.remove();
      started.leave();
    };
  }, [pairing, jobId]);

  const stop = useCallback(() => {
    void watch.current?.stop();
  }, []);

  return { screen, stop };
};
