import type { LiveView } from "@repo/contracts/live-view";

import {
  appearanceInTelegram,
  tellTelegram,
} from "../telegram/telegram-app.ts";
import { stopWork, ViewRefusedError, watchNext } from "./live-requests.ts";
import {
  hasPicture,
  onStop,
  showLine,
  showNote,
  showPicture,
  showState,
  showStop,
  showWords,
} from "./live-screen.ts";

const oldAfterMillis = 5000;
const restMillis = 1000;

const refusedStatuses: ReadonlySet<number> = new Set([400, 401, 403, 404]);

const openingText = "Opening the view…";
const liveText = "Live";
const lostText = "Connection lost. I connect again…";
const silentPageText = "The page gives no new picture now.";
const noBrowserText = "No page is open";
const endedText = "Ended";
const closedText = "Closed";
const refusedWords =
  "This view does not open here. Tap Show me in your own chat with Billy.";
const sendStartedNote =
  "The send of the form already started. Stop cannot take it back.";
const notStoppedNote = "I could not stop it. Try again.";

let seenPictureId: string | undefined;
let stopControl: "hidden" | "ready" | "waiting" = "ready";
let stopNote = "";
let hasSendStarted = false;
let isClosed = false;
let isPictureOld = false;
let pictureTimer: ReturnType<typeof setTimeout> | undefined;
let connectionTimer: ReturnType<typeof setTimeout> | undefined;

const untilCalled = (start: (done: () => void) => void) =>
  // oxlint-disable-next-line promise/avoid-new
  new Promise<void>((resolve) => {
    start(resolve);
  });

const rest = () =>
  untilCalled((done) => {
    setTimeout(done, restMillis);
  });

const untilVisible = () =>
  untilCalled((done) => {
    document.addEventListener("visibilitychange", done, { once: true });
  });

const stopPictureTimer = () => {
  clearTimeout(pictureTimer);
  pictureTimer = undefined;
};

const showOld = (text: string) => {
  stopPictureTimer();
  isPictureOld = true;
  showState("old", text);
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
  showNote(`${warning} ${stopNote}`.trim());
  showStop(isClosed ? "hidden" : stopControl);
};

const showWithoutPicture = (
  state: "ended" | "no_browser" | "opening",
  stateText: string,
  words: string
) => {
  seenPictureId = undefined;
  showState(state, stateText);
  showWords(words);
};

const close = (stateText: string, words: string) => {
  stopPictureTimer();
  clearTimeout(connectionTimer);
  isClosed = true;
  hasSendStarted = false;
  showFooter();
  showWithoutPicture("ended", stateText, words);
};

const showMissingPicture = (line: string) => {
  if (!hasPicture()) {
    showWithoutPicture("opening", openingText, "");
  }
  showLine(line);
  if (isPictureOld) {
    showSilentPage();
  } else {
    waitForPicture();
  }
};

const show = async (view: LiveView) => {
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
  await showPicture(view.picture);
  seenPictureId = view.picture.pictureId;
  showLine(view.line);
  confirmFresh();
  waitForPicture();
  showState("live", liveText);
};

const isRefused = (error: unknown) =>
  error instanceof ViewRefusedError && refusedStatuses.has(error.status);

const goesOnAfterNext = async () => {
  try {
    const view = await watchNext(seenPictureId);
    await show(view);
    return view._tag !== "Ended";
  } catch (error) {
    if (isRefused(error)) {
      close(closedText, refusedWords);
      return false;
    }
    showLostConnection();
    await rest();
    return true;
  }
};

const watch = async () => {
  // oxlint-disable-next-line no-await-in-loop
  while (await goesOnAfterNext()) {
    if (document.hidden) {
      showLostConnection();
      // oxlint-disable-next-line no-await-in-loop
      await untilVisible();
    }
  }
};

const changeStop = (control: typeof stopControl, note = "") => {
  stopControl = control;
  stopNote = note;
  showFooter();
};

const stop = async () => {
  changeStop("waiting");
  try {
    const { text } = await stopWork();
    changeStop("hidden", text);
  } catch {
    changeStop("ready", isClosed ? "" : notStoppedNote);
  }
};

const open = () => {
  const { theme } = appearanceInTelegram();
  if (theme !== undefined) {
    document.documentElement.dataset["theme"] = theme;
  }
  tellTelegram("web_app_ready");
  tellTelegram("web_app_expand");
  tellTelegram("web_app_setup_swipe_behavior", { allow_vertical_swipe: false });
  onStop(stop);
  waitForAnswer();
  void watch();
};

open();
