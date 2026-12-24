import type { CopyForm } from "./copy-page.ts";
import { bodyScript, bodyStyle } from "./generated/body.ts";
import { liveScript } from "./generated/live.ts";
import { escapeMarkup } from "./markup.ts";
import { bodyPolicy, bodySandbox, livePolicy } from "./network-block.ts";
import type { PageAppearance, PageDrawing } from "./page-drawing.ts";
import { linksBySource } from "./page-links.ts";

const dataBlock = (id: string, data: unknown) =>
  `<script type="application/json" id="${id}">${JSON.stringify(data).replaceAll("<", String.raw`\u003c`)}</script>`;

const rootAttributes = (
  { locale }: PageDrawing,
  { theme, textScale }: PageAppearance
) =>
  [
    `lang="${escapeMarkup(locale)}"`,
    ...(theme === undefined ? [] : [`data-theme="${theme}"`]),
    ...(textScale === undefined
      ? []
      : [`style="font-size: ${textScale * 100}%"`]),
  ].join(" ");

const noNameLookup = '<meta http-equiv="x-dns-prefetch-control" content="off">';

const documentHead = (name: string, policy: string) =>
  [
    '<meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${policy}">`,
    '<meta name="referrer" content="no-referrer">',
    '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">',
    `<title>${escapeMarkup(name)}</title>`,
  ].join("");

const bodyDocument = (
  drawing: PageDrawing,
  attributes: string,
  headOfCopy = ""
) =>
  `<!doctype html><html ${attributes}><head>${documentHead(drawing.name, bodyPolicy)}${headOfCopy}<style>${bodyStyle}</style></head><body><main></main>${dataBlock("page-drawing", drawing)}<script>${bodyScript}</script></body></html>`;

export const pageBodyDocument = (
  drawing: PageDrawing,
  appearance: PageAppearance = {}
) => bodyDocument(drawing, rootAttributes(drawing, appearance));

export const pageCopyDocument = (drawing: PageDrawing, form: CopyForm) =>
  bodyDocument(
    drawing,
    `${rootAttributes(drawing, { theme: "light" })} data-copy="${form}"`,
    noNameLookup
  );

const liveStyle =
  ":root{color-scheme:light dark}html,body{margin:0;height:100%}iframe{display:block;border:0;width:100%;height:100dvh}";

export const livePageDocument = (
  drawing: PageDrawing,
  appearance: PageAppearance = {}
) =>
  `<!doctype html><html ${rootAttributes(drawing, appearance)}><head>${documentHead(drawing.name, livePolicy)}<style>${liveStyle}</style></head><body>${dataBlock("page-links", linksBySource(drawing.sources))}<script>${liveScript}</script><iframe title="${escapeMarkup(drawing.name)}" sandbox="${bodySandbox}" srcdoc="${escapeMarkup(pageBodyDocument(drawing, appearance))}"></iframe></body></html>`;
