import { copyViewports } from "@repo/billy-page/copy";
import type { PageProblem, PageTable } from "@repo/billy-page/drawing";
import { Context } from "effect";
import type { Effect } from "effect";

import type { PageNotDrawn } from "./page-not-drawn.ts";

export const phoneScreen = copyViewports.picture;

export interface PageScreen {
  readonly top: number;
  readonly height: number;
}

export interface PagePictureRequest {
  readonly document: string;
  readonly screen?: PageScreen;
  readonly timeoutMillis: number;
}

export interface DrawnPage {
  readonly picture: Uint8Array;
  readonly problems: readonly PageProblem[];
  readonly height: number;
  readonly browserMillis: number;
}

export interface DrawnFile {
  readonly bytes: Uint8Array;
  readonly browserMillis: number;
}

export interface DrawnTables {
  readonly tables: readonly PageTable[];
  readonly browserMillis: number;
}

type Draw<Drawn> = (
  request: PagePictureRequest
) => Effect.Effect<Drawn, PageNotDrawn>;

export class PagePictures extends Context.Service<
  PagePictures,
  {
    readonly draw: Draw<DrawnPage>;
    readonly drawWholePage: Draw<DrawnFile>;
    readonly print: Draw<DrawnFile>;
    readonly readTables: Draw<DrawnTables>;
  }
>()("PagePictures") {}
