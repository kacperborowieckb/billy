import { Effect } from "effect";

import {
  noPageReached,
  pagesReachedBy,
} from "../billy-page/billy-page-forget.ts";
import type { PageReach } from "../billy-page/billy-page-forget.ts";
import {
  copiesWithOneStepOfNamingTurnsOf,
  withoutItsTurn,
} from "./forget-copies.ts";
import type { CopySeed } from "./forget-copies.ts";
import { scanForIds } from "./reference-scan.ts";
import type { ScannedRow } from "./reference-scan.ts";

const isOfNoEarlierVersion =
  ({ earlierVersionTurnIds }: PageReach) =>
  ({ turnEventId }: ScannedRow) =>
    turnEventId === undefined || !earlierVersionTurnIds.includes(turnEventId);

const onlyReadsNameTheirTurn = (row: ScannedRow) =>
  row.store === "file_text_reads" ? row : withoutItsTurn(row);

const samePages = (left: PageReach, right: PageReach) =>
  JSON.stringify(left) === JSON.stringify(right);

export const copiesWithPagesOf = Effect.fnUntraced(function* copiesWithPagesOf(
  seed: CopySeed,
  recordIds: readonly string[]
) {
  const { previewEventIds, forgottenJobIds = [], sourceTurns } = seed;
  const scan = { previewEventIds, forgottenJobIds };
  let pages = noPageReached;
  while (true) {
    const copiesOfPages = yield* scanForIds({
      ...scan,
      ids: pages.rewrittenPageIds,
    });
    const copiesOfFiles = yield* scanForIds({ ...scan, ids: pages.fileIds });
    const copies = yield* copiesWithOneStepOfNamingTurnsOf({
      ...seed,
      idCopies: [
        ...seed.idCopies,
        ...copiesOfPages.filter(isOfNoEarlierVersion(pages)),
        ...copiesOfFiles.map(onlyReadsNameTheirTurn),
      ],
    });
    const next = yield* pagesReachedBy({
      recordIds,
      jobIds: forgottenJobIds,
      requestEventIds: sourceTurns,
      turnEventIds: copies.turnEventIds,
    });
    if (samePages(pages, next)) {
      return { ...copies, rows: [...copies.rows, ...pages.rows], pages };
    }
    pages = next;
  }
});
