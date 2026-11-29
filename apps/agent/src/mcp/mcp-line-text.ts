const invisibleCharacters =
  /[\p{Cf}\p{Co}\p{Cn}\p{Cs}\p{Default_Ignorable_Code_Point}\u2800]/gu;

const spacesAndControlCharacters = /[\s\p{Cc}]+/gu;

const charactersThatCanFakeTheEndOfAQuote =
  /[\p{Quotation_Mark}\u02BA\u2033\u2036\u3003\\]/gu;

const cut = (text: string, maxCharacters: number) => {
  const characters = [...text];
  return characters.length <= maxCharacters
    ? text
    : `${characters.slice(0, maxCharacters).join("")}...`;
};

export const quotedServiceText = (text: string, maxCharacters: number) => {
  const shown = text
    .replaceAll(invisibleCharacters, "")
    .replaceAll(spacesAndControlCharacters, " ")
    .replaceAll(charactersThatCanFakeTheEndOfAQuote, "'")
    .trim();
  return shown === "" ? undefined : `"${cut(shown, maxCharacters)}"`;
};
