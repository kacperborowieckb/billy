import { markUntrustedContent } from "../notes/note.ts";

const fileTextMarker = "[Text of a File that other people may have written]";

export const markUntrustedFileText = (text: string) =>
  markUntrustedContent(`${fileTextMarker}\n${text}`);

export const holdsUntrustedFileText = (value: unknown): boolean =>
  JSON.stringify(value)?.includes(fileTextMarker) === true;
