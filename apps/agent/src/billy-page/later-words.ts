import { Option } from "effect";

import { ownWordsOf } from "../background-job/job-start.ts";
import type { Burst } from "../personal-agent/burst.ts";
import type { FrozenResearch } from "./page-source.ts";

export interface LaterWords {
  readonly text: string;
  readonly eventIds: readonly string[];
}

export const laterWordsOf = (burst: Option.Option<Burst>) =>
  Option.getOrUndefined(
    Option.flatMap(burst, (events) =>
      Option.map(ownWordsOf(events), (text): LaterWords => ({
        text,
        eventIds: events.map(({ eventId }) => eventId),
      }))
    )
  );

export const withLaterWords = (
  research: FrozenResearch,
  words: LaterWords | undefined,
  maxKept: number
): FrozenResearch => {
  if (words === undefined) {
    return research;
  }
  const { request, laterWords = [] } = research;
  return {
    ...research,
    laterWords: [...laterWords, words.text].slice(-maxKept),
    request: {
      ...request,
      messageEventIds: [
        ...new Set([...(request.messageEventIds ?? []), ...words.eventIds]),
      ],
    },
  };
};
