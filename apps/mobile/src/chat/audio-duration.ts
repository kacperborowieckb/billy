import { createAudioPlayer } from "expo-audio";

const loadWaitMillis = 5000;

export const audioDurationSecondsOf = (uri: string) =>
  // oxlint-disable-next-line promise/avoid-new
  new Promise<number | undefined>((resolve) => {
    const player = createAudioPlayer(uri);
    let settled = false;
    const settle = (durationSeconds: number | undefined) => {
      if (settled) {
        return;
      }
      settled = true;
      player.remove();
      resolve(durationSeconds);
    };
    const timer = setTimeout(() => settle(undefined), loadWaitMillis);
    player.addListener("playbackStatusUpdate", ({ isLoaded, duration }) => {
      if (isLoaded && duration > 0) {
        clearTimeout(timer);
        settle(duration);
      }
    });
  });
