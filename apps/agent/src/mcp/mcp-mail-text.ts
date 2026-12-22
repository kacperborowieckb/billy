import { Predicate } from "effect";

import { invisibleCharacters } from "./mcp-line-text.ts";

const plainAddress =
  /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/u;

export const isPlainAddress = (value: unknown): value is string =>
  Predicate.isString(value) && plainAddress.test(value);

const comparedAddressOf = (address: string) => address.toLowerCase();

export const isSameAddress = (first: string, second: string) =>
  comparedAddressOf(first) === comparedAddressOf(second);

export const withoutAddresses = (
  addresses: readonly string[],
  excluded: readonly string[]
) =>
  addresses.filter(
    (address, index) =>
      !excluded.some((other) => isSameAddress(other, address)) &&
      addresses.findIndex((other) => isSameAddress(other, address)) === index
  );

const emoji = /\p{RGI_Emoji}/gv;

const joinersInsideAWord =
  /(?<=[[\p{L}\p{M}]--\p{Script=Latin}])[\u200C\u200D](?=[[\p{L}\p{M}]--\p{Script=Latin}])/gv;

const otherControlCharacters = /[\p{Cc}\p{Zl}\p{Zp}]/u;

const lineBreaksAndTabs = /[\n\t]/gu;

const hasUnseenCharacter = (text: string) => {
  const rest = text.replaceAll(emoji, "").replaceAll(joinersInsideAWord, "");
  return (
    rest.replaceAll(invisibleCharacters, "") !== rest ||
    otherControlCharacters.test(rest)
  );
};

export const mailTextOf = (text: string) => text.replaceAll(/\r\n?/gu, "\n");

const lineTags = /<(?:\/?(?:div|p)(?: dir="(?:ltr|auto)")?|br ?\/?)>/gu;

const inlineTags = /<\/?span>/gu;

const htmlEntities = /&(?:amp|lt|gt|quot|#39|nbsp);/gu;

const anyEntity = /&#?\w+;/u;

const characterOfEntity: Readonly<Record<string, string>> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&nbsp;": " ",
};

const wordsIn = (text: string) => text.replaceAll(/\s+/gu, " ").trim();

export const isHtmlOfPlainText = (html: string, text: string) => {
  const withoutLayout = html
    .replaceAll(lineTags, " ")
    .replaceAll(inlineTags, "");
  return (
    !withoutLayout.includes("<") &&
    !anyEntity.test(withoutLayout.replaceAll(htmlEntities, " ")) &&
    wordsIn(
      withoutLayout.replaceAll(
        htmlEntities,
        (entity) => characterOfEntity[entity] ?? entity
      )
    ) === wordsIn(text)
  );
};

export const isShownInFull = (text: string) =>
  !hasUnseenCharacter(text.replaceAll(lineBreaksAndTabs, ""));

export const isShownInOneLine = (text: string) => !hasUnseenCharacter(text);
