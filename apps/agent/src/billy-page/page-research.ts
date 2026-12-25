import { linksIn } from "@repo/billy-page/links";
import { DateTime, Effect } from "effect";

import type { JobTrust } from "../background-job/job-trust.ts";
import type { TakenPicture } from "../background-job/taken-pictures.ts";
import type { RunTaint } from "../code-mode/script-taint.ts";
import { refused } from "./page-refused.ts";
import type {
  DeclaredResearch,
  FrozenResearch,
  ResearchRequest,
} from "./page-source.ts";
import type { PageValue } from "./page-value.ts";
import { fieldsOf } from "./research-fields.ts";
import {
  holdsKeptPicture,
  pictureNumbersIn,
  withKeptPictures,
} from "./research-pictures.ts";

export interface UpdatedPage {
  readonly pageId: string;
  readonly source: string;
  readonly cutInCall?: string;
}

export interface PageResearch {
  readonly jobId: string;
  readonly request: ResearchRequest;
  readonly updates: UpdatedPage | undefined;
  readonly isFoundUrl: (url: string) => boolean;
  readonly trust: () => JobTrust;
  readonly recordIdsRead: Effect.Effect<readonly string[]>;
  readonly pictures: Effect.Effect<readonly TakenPicture[]>;
}

const refuseUnfoundLinks = (
  { isFoundUrl }: PageResearch,
  { data }: Pick<DeclaredResearch, "data">
) => {
  const unfound = linksIn(data).filter((link) => !isFoundUrl(link));
  return unfound.length === 0
    ? Effect.void
    : Effect.fail(
        refused(
          `This job did not find ${unfound.length === 1 ? "the link" : "the links"} ${unfound.join(", ")}. Give each link exactly as a tool of this job gave it, or leave it out.`
        )
      );
};

const refuseLargeData = (
  { data }: Pick<DeclaredResearch, "data">,
  maxBytes: number
) =>
  new TextEncoder().encode(JSON.stringify(data)).byteLength > maxBytes
    ? Effect.fail(
        refused(
          `The data is larger than ${maxBytes} bytes. Keep only what the page shows.`
        )
      )
    : Effect.void;

const refuseUnknownPictures = (
  { data }: Pick<DeclaredResearch, "data">,
  taken: readonly TakenPicture[]
) => {
  if (holdsKeptPicture(data)) {
    return Effect.fail(
      refused("Name a picture by its number, as {picture: 1}.")
    );
  }
  const unknown = pictureNumbersIn(data).filter((number) =>
    taken.every(({ pictureNumber }) => pictureNumber !== number)
  );
  return unknown.length === 0
    ? Effect.void
    : Effect.fail(
        refused(
          `This job took no picture with the number ${unknown.join(", ")}.`
        )
      );
};

export interface ResearchLimits {
  readonly maxBytes: number;
}

export const researchValueOf = Effect.fnUntraced(function* researchValueOf(
  research: PageResearch,
  { name, data }: Pick<DeclaredResearch, "data" | "name">,
  { maxBytes, taint }: ResearchLimits & { readonly taint: RunTaint }
) {
  yield* refuseLargeData({ data }, maxBytes);
  yield* refuseUnfoundLinks(research, { data });
  const taken = yield* research.pictures;
  yield* refuseUnknownPictures({ data }, taken);
  const shownNumbers = pictureNumbersIn(data);
  return {
    source: name,
    data: withKeptPictures(data, taken),
    readAt: DateTime.formatIso(yield* DateTime.now),
    trustLevel: taint.trustLevel,
    readUntrustedFileText: taint.readUntrustedFileText,
    ownAccounts: research.trust().ownAccountsRead,
    recordIds: [
      ...new Set([
        research.jobId,
        ...(yield* research.recordIdsRead),
        ...(research.request.messageEventIds ?? []),
        ...taken
          .filter(({ pictureNumber }) => shownNumbers.includes(pictureNumber))
          .map(({ fileId }) => fileId),
      ]),
    ],
  } satisfies PageValue;
});

const requestWithResultsRead = Effect.fnUntraced(
  function* requestWithResultsRead({ request, recordIdsRead }: PageResearch) {
    const { earlierResults, ...asked } = request;
    if (earlierResults === undefined) {
      return request;
    }
    const read = yield* recordIdsRead;
    return {
      ...asked,
      earlierResults: earlierResults.filter(({ fileId }) =>
        read.includes(fileId)
      ),
    };
  }
);

export const frozenResearchOf = Effect.fnUntraced(function* frozenResearchOf(
  research: PageResearch,
  { data, ...source }: DeclaredResearch
) {
  return {
    ...source,
    fields: fieldsOf(data),
    request: yield* requestWithResultsRead(research),
    madeWith: research.trust(),
  } satisfies FrozenResearch;
});
