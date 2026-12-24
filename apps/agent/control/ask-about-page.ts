import {
  AskAboutPageAnswerSchema,
  askAboutPagePath,
  LastPageValuesSchema,
  lastPageValuesPath,
} from "@repo/contracts/billy-page";
import type { LastPageValues } from "@repo/contracts/billy-page";
import { Effect } from "effect";
import type { HttpClient } from "effect/http";

import type { FakeTelegramMessage } from "./fake-telegram-messages.ts";
import { decodedAs, OpenPageFailed } from "./page-ask.ts";
import type { askedWith } from "./page-ask.ts";

type AskWithProof = ReturnType<typeof askedWith>;

export type SayAboutPage = (
  text: string,
  index: number
) => Effect.Effect<readonly string[], unknown, HttpClient.HttpClient>;

const versionLine = ({ version, drawing }: LastPageValues) =>
  `The page of the first card: version ${version}, ${Object.values(
    drawing.sources
  )
    .map(({ data }) => JSON.stringify(data))
    .join(", ")}`;

export const askInTelegramLines = Effect.fnUntraced(
  function* askInTelegramLines(
    ask: AskWithProof,
    pageId: string,
    sentMessages: () => readonly FakeTelegramMessage[]
  ) {
    const { asked } = yield* ask(askAboutPagePath, { pageId }).pipe(
      Effect.flatMap(decodedAs(askAboutPagePath, AskAboutPageAnswerSchema))
    );
    const question = sentMessages().at(-1);
    return asked && question?.opensReply === true
      ? [
          `Ask Billy about this page: Telegram sendMessage "${question.text}" that opens the reply`,
        ]
      : yield* new OpenPageFailed({
          step: "Ask Billy about this page",
          detail: `asked is ${asked}, and the last message is "${question?.text}"`,
        });
  }
);

export const wordsAboutPageLines = (
  ask: AskWithProof,
  pageId: string,
  {
    texts,
    say,
  }: { readonly texts: readonly string[]; readonly say: SayAboutPage }
) =>
  Effect.forEach(
    texts,
    Effect.fnUntraced(function* wordsAboutPageLinesOfText(text, index) {
      const said = yield* say(text, index);
      const answer = yield* ask(lastPageValuesPath, { pageId });
      return [
        ...said,
        answer.status === 200
          ? versionLine(
              yield* decodedAs(lastPageValuesPath, LastPageValuesSchema)(answer)
            )
          : `The page of the first card: ${answer.status} ${answer.body}`,
      ];
    })
  ).pipe(Effect.map((lines) => lines.flat()));
