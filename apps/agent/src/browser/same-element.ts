import { isEnabled } from "./browser-look.ts";
import type { BrowserElement } from "./browser-look.ts";

export const actsAlike = (one: BrowserElement, other: BrowserElement) =>
  one.kind === other.kind &&
  one.asksFor === other.asksFor &&
  one.formAsksFor === other.formAsksFor &&
  isEnabled(one.states) === isEnabled(other.states);

export const isSameElement = (seen: BrowserElement, now: BrowserElement) =>
  seen.name === now.name && actsAlike(seen, now);
