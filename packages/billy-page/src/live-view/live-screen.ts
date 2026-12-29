import type { LivePicture } from "@repo/contracts/live-view";

import { letPictureZoom } from "./picture-zoom.ts";

export type ScreenState = "ended" | "live" | "no_browser" | "old" | "opening";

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

export const showState = (name: ScreenState, text: string) => {
  document.body.dataset["state"] = name;
  setText(state, text);
};

export const showLine = (text: string) => setText(line, text);

export const showNote = (text: string) => setText(note, text);

export const showPicture = async ({ jpegBase64 }: LivePicture) => {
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

export const showWords = (text: string) => {
  picture.hidden = true;
  picture.removeAttribute("src");
  showLine("");
  setText(words, text);
  words.hidden = false;
};

export const hasPicture = () => !picture.hidden;

export const onStop = (stop: () => Promise<void>) => {
  stopButton.addEventListener("click", () => {
    void stop();
  });
};

export const showStop = (shown: "hidden" | "ready" | "waiting") => {
  stopButton.hidden = shown === "hidden";
  stopButton.disabled = shown === "waiting";
  setText(stopButton, shown === "waiting" ? "Stopping…" : "Stop");
};
