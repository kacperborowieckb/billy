import { Effect } from "effect";

import type { DeclaredSource } from "./page-source.ts";

const valueReference = /\{\{[^{}]*\}\}/gu;

const valuePlace = "￼";

const numberInName = /(?<=[\p{L}\p{M}])\p{N}+(?:[.,]\p{N}+)*/gu;

const numberInText = /\p{N}+(?:[.,:/   ]\p{N}+)*/gu;

const characterReference =
  /&(?:#x(?<hex>[0-9a-f]+)|#(?<decimal>\d+)|(?<name>[a-z][a-z0-9]*));?/giu;

const fractions = new Map([
  ["frac14", "¼"],
  ["frac12", "½"],
  ["half", "½"],
  ["frac34", "¾"],
]);

const superscripts = new Map([
  ["sup1", "¹"],
  ["sup2", "²"],
  ["sup3", "³"],
]);

const largestCodePoint = 0x10_ff_ff;

const characterOf = (codePoint: number) =>
  codePoint <= largestCodePoint ? String.fromCodePoint(codePoint) : " ";

const withCharacters = (markup: string) =>
  markup.replaceAll(characterReference, (...match) => {
    const { hex, decimal, name } = match.at(-1) as Partial<
      Record<"hex" | "decimal" | "name", string>
    >;
    if (hex !== undefined) {
      return characterOf(Number.parseInt(hex, 16));
    }
    if (decimal !== undefined) {
      return characterOf(Number(decimal));
    }
    return fractions.get(name ?? "") ?? superscripts.get(name ?? "") ?? " ";
  });

const numbersIn = (text: string) =>
  text
    .replaceAll(valueReference, valuePlace)
    .replaceAll(numberInName, "")
    .match(numberInText) ?? [];

const numbersInMarkup = (markup: string) => numbersIn(withCharacters(markup));

const textAttributes: ReadonlySet<string> = new Set([
  "label",
  "alt",
  "caption",
  "title",
  "unit",
  "placeholder",
  "filter",
  "value",
]);

const holdsText = (name: string, shownByStyle: ReadonlySet<string>) =>
  textAttributes.has(name) ||
  name.startsWith("aria-") ||
  shownByStyle.has(name);

const styleComment = /\/\*[\s\S]*?\*\//gu;

const contentRule = /(?<![\w-])content\s*:\s*(?<shown>[^;}]*)/giu;

const styleString =
  /"(?<double>(?:[^"\\]|\\.)*)"|'(?<single>(?:[^'\\]|\\.)*)'/gu;

const styleEscape = /\\(?<code>[0-9a-f]{1,6})\s?/giu;

const shownAttribute = /attr\(\s*(?<name>[\w-]+)/giu;

const shownStringsOf = (style: string) =>
  [...style.matchAll(contentRule)].flatMap(({ groups }) =>
    [...(groups?.["shown"] ?? "").matchAll(styleString)].map(
      ({ groups: quoted }) =>
        (quoted?.["double"] ?? quoted?.["single"] ?? "").replaceAll(
          styleEscape,
          (_, code: string) => characterOf(Number.parseInt(code, 16))
        )
    )
  );

const attributesShownBy = (style: string) =>
  new Set(
    [...style.matchAll(shownAttribute)].map(({ groups }) =>
      (groups?.["name"] ?? "").toLowerCase()
    )
  );

interface LayoutParts {
  readonly texts: readonly string[];
  readonly attributes: readonly (readonly [string, string])[];
  readonly style: string;
}

const layoutPartsOf = async (layout: string): Promise<LayoutParts> => {
  const texts: string[] = [];
  const attributes: (readonly [string, string])[] = [];
  const styles: string[] = [];
  let isStyle = false;
  let text = "";
  const reader = new HTMLRewriter()
    .on("*", {
      element: (found) => {
        for (const [name = "", value = ""] of found.attributes) {
          attributes.push([name.toLowerCase(), value]);
        }
      },
    })
    .on("style", {
      element: (found) => {
        isStyle = true;
        found.onEndTag(() => {
          isStyle = false;
        });
      },
    })
    .onDocument({
      text: (chunk) => {
        text += chunk.text;
        if (chunk.lastInTextNode) {
          (isStyle ? styles : texts).push(text);
          text = "";
        }
      },
    });
  await reader.transform(new Response(layout)).text();
  return {
    texts,
    attributes,
    style: styles.join("\n").replaceAll(styleComment, " "),
  };
};

export const typedNumbersOf = (
  layout: string,
  sources: readonly Pick<DeclaredSource, "label">[]
) =>
  Effect.promise(() => layoutPartsOf(layout)).pipe(
    Effect.map(({ texts, attributes, style }) => {
      const shownByStyle = attributesShownBy(style);
      return [
        ...new Set([
          ...texts.flatMap(numbersInMarkup),
          ...attributes.flatMap(([name, value]) =>
            holdsText(name, shownByStyle) ? numbersInMarkup(value) : []
          ),
          ...shownStringsOf(style).flatMap(numbersIn),
          ...sources.flatMap(({ label }) => numbersIn(label)),
        ]),
      ];
    })
  );
