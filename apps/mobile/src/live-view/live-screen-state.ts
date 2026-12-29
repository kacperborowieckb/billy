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

export const liveScreenOf = (
  change: (part: Partial<LiveScreenState>) => void
): LiveScreen => ({
  showState: (state, stateText) => change({ state, stateText }),
  showLine: (line) => change({ line }),
  showNote: (note) => change({ note }),
  showStop: (stop) => change({ stop }),
  showWords: (words) => change({ words, line: "", pictureUri: undefined }),
  showPicture: ({ jpegBase64 }) => {
    if (jpegBase64 !== undefined) {
      change({
        words: "",
        pictureUri: `data:image/jpeg;base64,${jpegBase64}`,
      });
    }
    return Promise.resolve();
  },
});
