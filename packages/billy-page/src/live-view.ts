import {
  liveViewScript,
  liveViewScriptHash,
  liveViewStyle,
} from "./generated/live-view.ts";
import { escapeMarkup } from "./markup.ts";
import { policyFor } from "./network-block.ts";

export interface LiveViewRoutes {
  readonly watchPath: string;
  readonly stopPath: string;
  readonly watchPassScheme: string;
}

export const liveViewPolicy = `${policyFor([liveViewScriptHash])}; connect-src 'self'`;

export const liveViewDocument = ({
  watchPath,
  stopPath,
  watchPassScheme,
}: LiveViewRoutes) =>
  `<!doctype html><html lang="en" data-watch-path="${escapeMarkup(watchPath)}" data-stop-path="${escapeMarkup(stopPath)}" data-watch-pass-scheme="${escapeMarkup(watchPassScheme)}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${liveViewPolicy}"><meta name="referrer" content="no-referrer"><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover"><title>Billy</title><style>${liveViewStyle}</style></head><body data-state="opening"><header><p id="state" role="status">Opening the view…</p><p id="line"></p></header><main id="stage"><img id="picture" alt="The page that Billy has open" draggable="false" hidden><p id="words" role="status" hidden></p></main><footer><p id="note" role="status"></p><button id="stop" type="button" hidden>Stop</button></footer><script>${liveViewScript}</script></body></html>`;
