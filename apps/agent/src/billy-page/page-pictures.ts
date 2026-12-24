import type { PageProblem } from "@repo/billy-page/drawing";
import { Context } from "effect";
import type { Effect } from "effect";

import type { PageNotDrawn } from "./page-not-drawn.ts";

export const phoneScreen = { width: 390, height: 844 } as const;

export interface PagePictureRequest {
  readonly document: string;
  readonly top?: number;
  readonly timeoutMillis: number;
}

export interface DrawnPage {
  readonly picture: Uint8Array;
  readonly problems: readonly PageProblem[];
  readonly height: number;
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
