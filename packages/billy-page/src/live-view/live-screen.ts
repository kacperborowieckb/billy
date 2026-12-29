import type { LiveScreen } from "./live-watch.ts";
import { letPictureZoom } from "./picture-zoom.ts";

const partOf = <Part extends HTMLElement>(selector: string) => {
  const part = document.querySelector<Part>(selector);
  if (part === null) {
    throw new Error(`The live view has no ${selector}`);
  }
  return part;
};

const picture = partOf<HTMLImageElement>("#picture");
const words = partOf("#words");
const line = partOf("#line");
const state = partOf("#state");
const note = partOf("#note");
const stopButton = partOf<HTMLButtonElement>("#stop");

const { keepPlacement } = letPictureZoom(partOf("#stage"), picture);

const setText = (part: HTMLElement, text: string) => {
  if (part.textContent !== text) {
    part.textContent = text;
  }
};

const showState: LiveScreen["showState"] = (name, text) => {
  document.body.dataset["state"] = name;
  setText(state, text);
};

const showLine: LiveScreen["showLine"] = (text) => setText(line, text);

const showNote: LiveScreen["showNote"] = (text) => setText(note, text);

const showPicture: LiveScreen["showPicture"] = async ({ jpegBase64 }) => {
  if (jpegBase64 === undefined) {
    return;
  }
  const next = new Image();
  next.src = `data:image/jpeg;base64,${jpegBase64}`;
  await next.decode();
  picture.src = next.src;
  await picture.decode();
  picture.hidden = false;
  words.hidden = true;
  keepPlacement();
};

const showWords: LiveScreen["showWords"] = (text) => {
  picture.hidden = true;
  picture.removeAttribute("src");
  showLine("");
  setText(words, text);
  words.hidden = false;
};

export const onStop = (stop: () => Promise<void>) => {
  stopButton.addEventListener("click", () => {
    void stop();
  });
};

const showStop: LiveScreen["showStop"] = (shown) => {
  stopButton.hidden = shown === "hidden";
  stopButton.disabled = shown === "waiting";
  setText(stopButton, shown === "waiting" ? "Stopping…" : "Stop");
};

export const liveScreen: LiveScreen = {
  showState,
  showLine,
  showNote,
  showPicture,
  showWords,
  showStop,
};
