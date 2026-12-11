export const triggerNeedsOwnerWordsMessage =
  "Code did not set up a watch, because no message of this request has words that the Owner wrote. Tell the Owner that you watch something only when they ask for it in their own words. Nothing is watched.";

export const controlNeedsOwnerWordsMessage =
  "Code did not change the watch, because no message of this request has words that the Owner wrote. Tell the Owner that you change a watch only when they ask for it in their own words. Nothing changed.";

export const triggerNotSetUpMessage =
  "The watch could not be set up or changed. Tell the Owner that you could not do it and that nothing changed.";

export const incompleteSetUpMessage =
  "set_up needs label, when, script, and exactly one of sources, read, or page. The sources need at least one of trackerIds, notes, or fileExtracts. Call it again with all of them.";

export const incompleteChangeMessage =
  "change needs watchId and at least one of label, when, sources, read, page, script, or endDay that differs from now. Give only one of sources, read, or page. Sources need at least one of trackerIds, notes, or fileExtracts.";

export const unknownWatchMessage =
  "There is no watch with this id. Call list and use a watchId from it.";

export const stoppedWatchMessage =
  "This watch is stopped and cannot start again. Set up a new watch when the Owner wants one.";

export const pastEndDayMessage =
  "endDay must be a real date as YYYY-MM-DD, today or later.";
