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

const liveText = "Live";
const lostText = "Connection lost. I connect again…";
const silentPageText = "The page gives no new picture now. This one is old.";
const noBrowserText = "No page is open";
const endedText = "Ended";
const closedText = "Closed";
const refusedWords =
  "This view does not open here. Tap Show me in your own chat with Billy.";
const sendingNote = "The form is on its way. Stop cannot take it back.";
const notStoppedNote = "I could not stop it. Try again.";

let seenPictureId: string | undefined;
let stopButton: Parameters<typeof showStop>[0] = "ready";
let stopNote = "";
let oldTimer: ReturnType<typeof setTimeout> | undefined;
let textWhenOld = lostText;

const rest = async () => {
  const { promise: rested, resolve } = Promise.withResolvers<undefined>();
  setTimeout(resolve, restMillis);
  await rested;
};

const untilVisible = async () => {
  const { promise: shown, resolve } = Promise.withResolvers<Event>();
  document.addEventListener("visibilitychange", resolve, { once: true });
  await shown;
};

const showOld = () => showState("old", textWhenOld);

const confirmLive = () => {
  clearTimeout(oldTimer);
  textWhenOld = lostText;
  oldTimer = setTimeout(showOld, oldAfterMillis);
  showState("live", liveText);
};

const showFooter = (isSending: boolean) => {
  showNote(isSending && stopNote === "" ? sendingNote : stopNote);
  showStop(stopButton);
};

const showLostConnection = () => {
  clearTimeout(oldTimer);
  textWhenOld = lostText;
  showOld();
};

const showWithoutPicture = (
  state: "ended" | "no_browser",
  stateText: string,
  words: string
) => {
  clearTimeout(oldTimer);
  seenPictureId = undefined;
  showState(state, stateText);
  showWords(words);
};

const show = async (view: LiveView) => {
  switch (view._tag) {
    case "Live": {
      showFooter(view.isSending);
      if (view.picture === undefined) {
        textWhenOld = silentPageText;
        if (!hasPicture()) {
          showLine(view.line);
        }
        await rest();
        return;
      }
      await showPicture(view.picture);
      seenPictureId = view.picture.pictureId;
      showLine(view.line);
      confirmLive();
      return;
    }
    case "NoBrowser": {
      showFooter(view.isSending);
      showWithoutPicture("no_browser", noBrowserText, view.text);
      await rest();
      return;
    }
    case "Ended": {
      showFooter(false);
      showStop("hidden");
      showWithoutPicture("ended", endedText, view.text);
      return;
    }
    default: {
      view satisfies never;
    }
  }
};

const isRefused = (error: unknown) =>
  error instanceof ViewRefusedError && refusedStatuses.has(error.status);

const closeRefused = () => {
  showStop("hidden");
  showNote("");
  showWithoutPicture("ended", closedText, refusedWords);
};

const goesOnAfterNext = async () => {
  try {
    const view = await watchNext(seenPictureId);
    await show(view);
    return view._tag !== "Ended";
  } catch (error) {
    if (isRefused(error)) {
      closeRefused();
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

const changeStop = (next: typeof stopButton) => {
  stopButton = next;
  showStop(stopButton);
};

const stop = async () => {
  changeStop("waiting");
  try {
    const { text } = await stopWork();
    stopNote = text;
    changeStop("hidden");
  } catch {
    stopNote = notStoppedNote;
    changeStop("ready");
  }
  showNote(stopNote);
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
  void watch();
};

open();
