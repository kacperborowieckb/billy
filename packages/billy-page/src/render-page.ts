import { bodyScript, bodyStyle } from "./generated/body.ts";
import { liveScript } from "./generated/live.ts";
import { bodyPolicy, bodySandbox, livePolicy } from "./network-block.ts";
import type { PageAppearance, PageDrawing } from "./page-drawing.ts";
import { linksBySource } from "./page-links.ts";

const escapeMarkup = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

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

const documentHead = (name: string, policy: string) =>
  [
    '<meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${policy}">`,
    '<meta name="referrer" content="no-referrer">',
    '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">',
    `<title>${escapeMarkup(name)}</title>`,
  ].join("");

export const pageBodyDocument = (
  drawing: PageDrawing,
  appearance: PageAppearance = {}
) =>
  `<!doctype html><html ${rootAttributes(drawing, appearance)}><head>${documentHead(drawing.name, bodyPolicy)}<style>${bodyStyle}</style></head><body><main></main>${dataBlock("page-drawing", drawing)}<script>${bodyScript}</script></body></html>`;

const liveStyle =
  ":root{color-scheme:light dark}html,body{margin:0;height:100%}iframe{display:block;border:0;width:100%;height:100dvh}";

export const livePageDocument = (
  drawing: PageDrawing,
  appearance: PageAppearance = {}
) =>
  `<!doctype html><html ${rootAttributes(drawing, appearance)}><head>${documentHead(drawing.name, livePolicy)}<style>${liveStyle}</style></head><body>${dataBlock("page-links", linksBySource(drawing.sources))}<script>${liveScript}</script><iframe title="${escapeMarkup(drawing.name)}" sandbox="${bodySandbox}" srcdoc="${escapeMarkup(pageBodyDocument(drawing, appearance))}"></iframe></body></html>`;
