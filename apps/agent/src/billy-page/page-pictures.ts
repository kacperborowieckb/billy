import type { PageProblem } from "@repo/billy-page/drawing";
import { Context } from "effect";
import type { Effect } from "effect";

import type { PageNotDrawn } from "./page-not-drawn.ts";

export interface PagePictureRequest {
  readonly document: string;
  readonly timeoutMillis: number;
}

export interface DrawnPage {
  readonly picture: Uint8Array;
  readonly problems: readonly PageProblem[];
  readonly browserMillis: number;
}

export class PagePictures extends Context.Service<
  PagePictures,
  {
    readonly draw: (
      request: PagePictureRequest
    ) => Effect.Effect<DrawnPage, PageNotDrawn>;
  }
>()("PagePictures") {}
