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

const pictureLoadMillis = 5000;

export type PictureLoad = "failed" | "loaded";

export interface AppLiveScreen {
  readonly screen: LiveScreen;
  readonly endPictureLoad: (load: PictureLoad) => void;
}

export const appLiveScreenOf = (
  change: (part: Partial<LiveScreenState>) => void
): AppLiveScreen => {
  let loadedUri: string | undefined;
  let endLoad: ((load: PictureLoad) => void) | undefined;

  const endPictureLoad = (load: PictureLoad) => endLoad?.(load);

  const removePicture = () => {
    loadedUri = undefined;
    change({ pictureUri: undefined });
  };

  const loadOf = async (pictureUri: string) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // oxlint-disable-next-line promise/avoid-new
    const load = await new Promise<PictureLoad>((resolve) => {
      endLoad = resolve;
      timer = setTimeout(() => resolve("failed"), pictureLoadMillis);
      change({ words: "", pictureUri });
    });
    clearTimeout(timer);
    endLoad = undefined;
    return load;
  };

  return {
    endPictureLoad,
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
        if (jpegBase64 === undefined || pictureUri === loadedUri) {
          return;
        }
        if ((await loadOf(pictureUri)) === "failed") {
          removePicture();
          throw new Error("The picture did not load");
        }
        loadedUri = pictureUri;
      },
    },
  };
};
