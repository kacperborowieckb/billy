import { openingText } from "@repo/billy-page/live-watch";
import type {
  LiveScreen,
  ScreenState,
  StopControl,
} from "@repo/billy-page/live-watch";

export interface LiveScreenState {
  readonly state: ScreenState;
  readonly stateText: string;
  readonly line: string;
  readonly words: string;
  readonly note: string;
  readonly stop: StopControl;
  readonly pictureUri: string | undefined;
}

export const openingScreen: LiveScreenState = {
  state: "opening",
  stateText: openingText,
  line: "",
  words: "",
  note: "",
  stop: "hidden",
  pictureUri: undefined,
};

const pictureWaitMillis = 5000;

export type PictureResult = "failed" | "shown";

export interface AppLiveScreen {
  readonly screen: LiveScreen;
  readonly endPictureWait: (result: PictureResult) => void;
}

export const appLiveScreenOf = (
  change: (part: Partial<LiveScreenState>) => void
): AppLiveScreen => {
  let shownUri: string | undefined;
  let endWait: ((result: PictureResult) => void) | undefined;

  const endPictureWait = (result: PictureResult) => endWait?.(result);

  const removePicture = () => {
    shownUri = undefined;
    change({ pictureUri: undefined });
  };

  const resultOf = async (pictureUri: string) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // oxlint-disable-next-line promise/avoid-new
    const result = await new Promise<PictureResult>((resolve) => {
      endWait = resolve;
      timer = setTimeout(() => resolve("failed"), pictureWaitMillis);
      change({ words: "", pictureUri });
    });
    clearTimeout(timer);
    endWait = undefined;
    return result;
  };

  return {
    endPictureWait,
    screen: {
      showState: (state, stateText) => change({ state, stateText }),
      showLine: (line) => change({ line }),
      showNote: (note) => change({ note }),
      showStop: (stop) => change({ stop }),
      showWords: (words) => {
        removePicture();
        change({ words, line: "" });
      },
      showPicture: async ({ jpegBase64 }) => {
        const pictureUri = `data:image/jpeg;base64,${jpegBase64}`;
        if (jpegBase64 === undefined || pictureUri === shownUri) {
          return;
        }
        if ((await resultOf(pictureUri)) === "failed") {
          removePicture();
          throw new Error("The picture did not show");
        }
        shownUri = pictureUri;
      },
    },
  };
};
