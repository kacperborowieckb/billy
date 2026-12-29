import type {
  LivePicture,
  LiveView,
  StopLiveViewAnswer,
} from "@repo/contracts/live-view";

export type ScreenState = "ended" | "live" | "no_browser" | "old" | "opening";

export type StopControl = "hidden" | "ready" | "waiting";

export interface LiveScreen {
  readonly showState: (name: ScreenState, text: string) => void;
  readonly showLine: (text: string) => void;
  readonly showNote: (text: string) => void;
  readonly showPicture: (picture: LivePicture) => Promise<void>;
  readonly showWords: (text: string) => void;
  readonly showStop: (control: StopControl) => void;
}

export interface LiveRequests {
  readonly watchNext: (seenPictureId: string | undefined) => Promise<LiveView>;
  readonly stopWork: () => Promise<StopLiveViewAnswer>;
}

export interface LiveWatch {
  readonly stop: () => Promise<void>;
  readonly setVisible: (isVisible: boolean) => void;
  readonly leave: () => void;
}

export class ViewRefusedError extends Error {
  override readonly name = "ViewRefusedError";
  readonly status: number;

  constructor(status: number) {
    super(`The live view answered ${status}`);
    this.status = status;
  }
}

export const watchWaitMillis = 5000;
export const stopWaitMillis = 6000;
export const openingText = "Opening the view…";

const oldAfterMillis = 5000;
const restMillis = 1000;

const refusedStatuses: ReadonlySet<number> = new Set([400, 401, 403, 404]);

const liveText = "Live";
const lostText = "Connection lost. I connect again…";
const silentPageText = "The page gives no new picture now.";
const noBrowserText = "No page is open";
const endedText = "Ended";
const closedText = "Closed";
const sendStartedNote =
  "The send of the form already started. Stop cannot take it back.";
const notStoppedNote = "I could not stop it. Try again.";

const isRefused = (error: unknown) =>
  error instanceof ViewRefusedError && refusedStatuses.has(error.status);

const untilCalled = (start: (done: () => void) => void) =>
  // oxlint-disable-next-line promise/avoid-new
  new Promise<void>((resolve) => {
    start(resolve);
  });

const rest = () =>
  untilCalled((done) => {
    setTimeout(done, restMillis);
  });

export const startLiveWatch = ({
  screen,
  requests,
  refusedWords,
}: {
  readonly screen: LiveScreen;
  readonly requests: LiveRequests;
  readonly refusedWords: string;
}): LiveWatch => {
  let seenPictureId: string | undefined;
  let stopControl: StopControl = "ready";
  let stopNote = "";
  let hasSendStarted = false;
  let isClosed = false;
  let isVisible = true;
  let timesHidden = 0;
  let isPictureShown = false;
  let isPictureOld = false;
  let pictureTimer: ReturnType<typeof setTimeout> | undefined;
  let connectionTimer: ReturnType<typeof setTimeout> | undefined;
  let goOnWatching: (() => void) | undefined;

  const stopPictureTimer = () => {
    clearTimeout(pictureTimer);
    pictureTimer = undefined;
  };

  const stopTimers = () => {
    stopPictureTimer();
    clearTimeout(connectionTimer);
  };

  const showOld = (text: string) => {
    stopPictureTimer();
    isPictureOld = true;
    screen.showState("old", text);
  };

  const showSilentPage = () => showOld(silentPageText);

  const showLostConnection = () => showOld(lostText);

  const waitForPicture = () => {
    pictureTimer ??= setTimeout(showSilentPage, oldAfterMillis);
  };

  const waitForAnswer = () => {
    clearTimeout(connectionTimer);
    connectionTimer = setTimeout(showLostConnection, oldAfterMillis);
  };

  const confirmFresh = () => {
    stopPictureTimer();
    isPictureOld = false;
  };

  const showFooter = () => {
    const warning =
      hasSendStarted && stopControl !== "hidden" ? sendStartedNote : "";
    screen.showNote(`${warning} ${stopNote}`.trim());
    screen.showStop(isClosed ? "hidden" : stopControl);
  };

  const showWithoutPicture = (
    state: "ended" | "no_browser" | "opening",
    stateText: string,
    words: string
  ) => {
    seenPictureId = undefined;
    isPictureShown = false;
    screen.showState(state, stateText);
    screen.showWords(words);
  };

  const close = (stateText: string, words: string) => {
    stopTimers();
    isClosed = true;
    hasSendStarted = false;
    showFooter();
    showWithoutPicture("ended", stateText, words);
  };

  const showMissingPicture = (line: string) => {
    if (!isPictureShown) {
      showWithoutPicture("opening", openingText, "");
    }
    screen.showLine(line);
    if (isPictureOld) {
      showSilentPage();
    } else {
      waitForPicture();
    }
  };

  const isBeforeLastHide = (timesHiddenAtAsk: number) =>
    timesHiddenAtAsk !== timesHidden;

  const show = async (view: LiveView, timesHiddenAtAsk: number) => {
    if (view._tag === "Ended") {
      close(endedText, view.text);
      return;
    }
    waitForAnswer();
    ({ hasSendStarted } = view);
    showFooter();
    if (view._tag === "NoBrowser") {
      confirmFresh();
      showWithoutPicture("no_browser", noBrowserText, view.text);
      await rest();
      return;
    }
    if (view.picture === undefined) {
      showMissingPicture(view.line);
      await rest();
      return;
    }
    await screen.showPicture(view.picture);
    isPictureShown = true;
    if (isClosed || isBeforeLastHide(timesHiddenAtAsk)) {
      return;
    }
    seenPictureId = view.picture.pictureId;
    screen.showLine(view.line);
    confirmFresh();
    waitForPicture();
    screen.showState("live", liveText);
  };

  const showNext = async () => {
    const timesHiddenAtAsk = timesHidden;
    try {
      const view = await requests.watchNext(seenPictureId);
      const isCurrent =
        view._tag === "Ended" || !isBeforeLastHide(timesHiddenAtAsk);
      if (!isClosed && isCurrent) {
        await show(view, timesHiddenAtAsk);
      }
    } catch (error) {
      if (isClosed) {
        return;
      }
      if (isRefused(error)) {
        close(closedText, refusedWords);
        return;
      }
      showLostConnection();
      await rest();
    }
  };

  const untilVisible = async () => {
    if (!isVisible) {
      await untilCalled((done) => {
        goOnWatching = done;
      });
    }
  };

  const goesOnAfterNext = async () => {
    await showNext();
    await untilVisible();
    return !isClosed;
  };

  const watch = async () => {
    let goesOn = true;
    while (goesOn) {
      // oxlint-disable-next-line no-await-in-loop
      goesOn = await goesOnAfterNext();
    }
  };

  const changeStop = (control: StopControl, note = "") => {
    stopControl = control;
    stopNote = note;
    showFooter();
  };

  waitForAnswer();
  void watch();

  return {
    stop: async () => {
      changeStop("waiting");
      try {
        const { text } = await requests.stopWork();
        changeStop("hidden", text);
      } catch {
        changeStop("ready", isClosed ? "" : notStoppedNote);
      }
    },
    setVisible: (nowVisible) => {
      if (isClosed || nowVisible === isVisible) {
        return;
      }
      isVisible = nowVisible;
      seenPictureId = undefined;
      if (isVisible) {
        waitForAnswer();
        goOnWatching?.();
        return;
      }
      timesHidden += 1;
      stopTimers();
      showLostConnection();
    },
    leave: () => {
      isClosed = true;
      stopTimers();
      goOnWatching?.();
    },
  };
};
