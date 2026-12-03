import { tokens } from "../theme/theme";

export const bubblePaddingVertical = tokens.space["space-2"];

export const messageLineHeight = tokens.text.body.lineHeight - 2;

export const detailLineHeight = tokens.text.label.lineHeight - 2;

export const singleLineBubbleHeight =
  messageLineHeight + 2 * bubblePaddingVertical;

export const screenEdgeInset = tokens.space["space-4"];
