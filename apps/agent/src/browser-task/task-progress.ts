import { Effect } from "effect";

import type { BrowserLook } from "../browser/browser-look.ts";
import { sha256Hex } from "../sha256-hex.ts";

const viewKeyOf = ({
  url,
  text,
  elements,
}: Pick<BrowserLook, "url" | "text" | "elements">) =>
  sha256Hex(JSON.stringify([url, text, elements]));

export const taskProgressOf = (maxMovesWithNothingNew: number) => {
  const seenViews = new Set<string>();
  const movesBeforeHint = Math.ceil(maxMovesWithNothingNew / 2);
  let lastView: string | undefined;
  let movesWithNothingNew = 0;

  const startMove = () => {
    movesWithNothingNew += 1;
  };

  const broughtNews = () => {
    movesWithNothingNew = 0;
  };

  const sawPage = Effect.fnUntraced(function* sawPage(
    look: BrowserLook,
    { stepRan }: { readonly stepRan: boolean }
  ) {
    const view = yield* viewKeyOf(look);
    const isSameAsBefore = view === lastView;
    if (stepRan && !seenViews.has(view)) {
      broughtNews();
    }
    seenViews.add(view);
    lastView = view;
    return { isSameAsBefore };
  });

  const startOver = () => {
    seenViews.clear();
    lastView = undefined;
    movesWithNothingNew = 0;
  };

  return {
    startMove,
    broughtNews,
    sawPage,
    startOver,
    hasStopped: () => movesWithNothingNew >= maxMovesWithNothingNew,
    hint: () =>
      movesWithNothingNew === movesBeforeHint
        ? `Your last ${movesWithNothingNew} moves brought nothing new. Try a different way, or finish. After ${maxMovesWithNothingNew - movesWithNothingNew} more such moves the task ends.`
        : undefined,
  };
};

export type TaskProgress = ReturnType<typeof taskProgressOf>;
