const endPunctuation = /[\s.,;:!?]+$/u;

export const quotedInLine = (text: string) => text.replace(endPunctuation, "");
