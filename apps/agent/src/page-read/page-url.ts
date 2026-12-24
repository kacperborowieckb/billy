import { Schema } from "effect";

export const maxPageUrlCharacters = 2048;

const readableProtocols: ReadonlySet<string> = new Set(["http:", "https:"]);

const isReadablePageUrl = (text: string) => {
  const url = URL.parse(text);
  return (
    url !== null &&
    readableProtocols.has(url.protocol) &&
    url.host !== "" &&
    url.username === "" &&
    url.password === ""
  );
};

export const PageUrl = Schema.String.pipe(
  Schema.check(
    Schema.isMaxLength(maxPageUrlCharacters),
    Schema.isPattern(/^https?:\/\/\S+$/iu),
    Schema.makeFilter(isReadablePageUrl)
  )
);

export const pageHostOf = (url: string) => URL.parse(url)?.host ?? "";

export const isWebAddress = (url: string) => /^https?:/iu.test(url);
