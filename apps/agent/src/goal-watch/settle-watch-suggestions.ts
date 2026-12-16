import { DateTime, Effect, Option } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";
import type { GoalHelp } from "../quiet-look/goal-help.ts";
import { GoalHelps } from "../quiet-look/goal-helps.ts";
import { hasPageWatchRoom } from "../trigger/page-watch-limit.ts";
import { isPageWatchRead } from "../trigger/trigger-read.ts";
import { Triggers } from "../trigger/triggers.ts";
import type { StoredTrigger } from "../trigger/triggers.ts";
import { dropWatchSuggestion } from "./goal-watch-rows.ts";
import { isSuggestionExpired, proposedTriggerOf } from "./open-suggestion.ts";
import type { SuggestionExpiry } from "./open-suggestion.ts";
import { isWatchedAlready } from "./watched-already.ts";

const stillFits = Effect.fnUntraced(function* stillFits({
  label,
  read,
}: StoredTrigger) {
  const triggers = yield* Triggers;
  return (
    read !== undefined &&
    isPageWatchRead(read) &&
    (yield* hasPageWatchRoom(triggers)) &&
    !isWatchedAlready(yield* triggers.listEveryWatch, { label, url: read.url })
  );
});

const staysOpen = Effect.fnUntraced(function* staysOpen(
  help: GoalHelp,
  trigger: StoredTrigger,
  behavior: SuggestionExpiry
) {
  if (help.toldAt !== undefined) {
    return !isSuggestionExpired(help, behavior, yield* DateTime.now);
  }
  return help.outcome === undefined && (yield* stillFits(trigger));
});

export const settleWatchSuggestions = Effect.fnUntraced(
  function* settleWatchSuggestions(behavior: SuggestionExpiry) {
    const { database } = yield* AgentStorage;
    const suggestions = (yield* (yield* GoalHelps).all).filter(
      ({ kind }) => kind === "watch"
    );
    for (const help of suggestions) {
      const trigger = yield* proposedTriggerOf(help);
      if (
        Option.isSome(trigger) &&
        !(yield* staysOpen(help, trigger.value, behavior))
      ) {
        yield* dropWatchSuggestion(database, help);
      }
    }
  }
);
