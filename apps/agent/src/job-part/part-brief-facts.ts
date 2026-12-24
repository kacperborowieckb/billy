import { Effect, Option, Schema } from "effect";

import { toolResultsOf } from "../approval/source-connections.ts";
import type { ToolResultOfTurn } from "../approval/source-connections.ts";
import type { TurnTrust } from "../approval/turn-trust.ts";
import type { SteeredJob } from "../background-job/job-turn-context.ts";
import { unmarkUntrustedContent } from "../notes/note.ts";
import { readPageToolName } from "../page-read/page-read-names.ts";
import type {
  JobWordsText,
  PartBriefFacts,
  PublicResult,
} from "../part-brief/part-brief-check.ts";
import type { OwnerMessageToolServices } from "../personal-agent/owner-message-tool-services.ts";
import { searchWebToolName } from "../web-search/web-search-names.ts";

const decodeSearch = Schema.decodeUnknownOption(
  Schema.Struct({
    results: Schema.Array(
      Schema.Struct({
        url: Schema.String,
        title: Schema.String,
        description: Schema.String,
      })
    ),
  })
);

const decodePage = Schema.decodeUnknownOption(
  Schema.Struct({ url: Schema.String, markdown: Schema.String })
);

const publicResultOf = (url: string, text: string): PublicResult => ({
  url: unmarkUntrustedContent(url).trim(),
  text: unmarkUntrustedContent(text),
});

const publicResultsOf = ({
  toolName,
  output,
}: ToolResultOfTurn): readonly PublicResult[] => {
  if (toolName === searchWebToolName) {
    return Option.toArray(decodeSearch(output)).flatMap(({ results }) =>
      results.flatMap(({ url, title, description }) => [
        publicResultOf(url, title),
        publicResultOf(url, description),
      ])
    );
  }
  return toolName === readPageToolName
    ? Option.toArray(decodePage(output)).map(({ url, markdown }) =>
        publicResultOf(url, markdown)
      )
    : [];
};

const jobWordsOf = ({
  startContext,
  steering,
}: SteeredJob): readonly JobWordsText[] => [
  ...[
    ...Option.match(startContext, {
      onNone: () => [],
      onSome: ({ earlierOwnerMessages = [], goal }) => [
        goal,
        ...earlierOwnerMessages,
      ],
    }),
    ...steering,
  ].map((text) => ({ text, author: "owner" as const })),
  ...Option.toArray(startContext).flatMap(({ plannedTask }) =>
    plannedTask === undefined
      ? []
      : [
          {
            text: unmarkUntrustedContent(plannedTask.text),
            author: "model" as const,
          },
        ]
  ),
];

type OwnerRecordServices = Pick<
  OwnerMessageToolServices,
  "followUpHabits" | "profile" | "progress" | "redactor" | "routines"
>;

const ownerContextHoldsPrivateText = Effect.fnUntraced(
  function* ownerContextHoldsPrivateText({
    profile,
    routines,
    followUpHabits,
  }: OwnerRecordServices) {
    return (
      (yield* profile.read).length > 0 ||
      (yield* routines.list).length > 0 ||
      (yield* followUpHabits.active).length > 0
    );
  }
);

interface PartBriefJobTurn {
  readonly job: SteeredJob;
  readonly eventId: string;
  readonly trust: Pick<TurnTrust, "knowsPrivateText">;
}

export const partBriefFactsOf = (
  services: OwnerRecordServices,
  { job, eventId, trust }: PartBriefJobTurn
): Effect.Effect<PartBriefFacts> =>
  Effect.gen(function* partBriefFactsEffect() {
    const results = toolResultsOf(
      yield* services.progress.completedFor(eventId)
    );
    return {
      jobWords: jobWordsOf(job),
      publicResults: results.flatMap(publicResultsOf),
      knowsPrivateText:
        trust.knowsPrivateText() ||
        (yield* ownerContextHoldsPrivateText(services)),
      operatorSecrets: services.redactor.secrets,
    };
  }).pipe(Effect.orDie);
