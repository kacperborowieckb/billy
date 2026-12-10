import { Option, Schema } from "effect";

export const invisibleCharacters =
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

export const shownLineTextOf = (text: string) =>
  text
    .replaceAll(invisibleCharacters, "")
    .replaceAll(spacesAndControlCharacters, " ")
    .replaceAll(charactersThatCanFakeTheEndOfAQuote, "'")
    .trim();

export const quotedServiceText = (text: string, maxCharacters: number) => {
  const shown = shownLineTextOf(text);
  return shown === "" ? undefined : `"${cut(shown, maxCharacters)}"`;
};

const decodeRecord = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.Json))
);

const decodeText = Schema.decodeUnknownOption(Schema.String);

export const shownFieldIn = (
  resultText: string,
  field: string,
  maxCharacters: number
): Option.Option<string> =>
  decodeRecord(resultText).pipe(
    Option.flatMap((record) => decodeText(record[field])),
    Option.map(shownLineTextOf),
    Option.filter((shown) => shown !== ""),
    Option.map((shown) => cut(shown, maxCharacters))
  );

export const quotedFieldIn = (
  resultText: string,
  field: string,
  maxCharacters: number
): Option.Option<string> =>
  shownFieldIn(resultText, field, maxCharacters).pipe(
    Option.map((shown) => `"${shown}"`)
  );
