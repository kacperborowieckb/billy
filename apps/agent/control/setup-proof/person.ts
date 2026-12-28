import { Data, Effect } from "effect";

import type { ProofLog } from "./proof-log.ts";
import { askOverNetwork } from "./stand-in-client.ts";
import type { StandInClient } from "./stand-in-client.ts";

export class WelcomeMissing extends Data.TaggedError("WelcomeMissing")<{
  readonly message: string;
}> {}

const welcomeChecksPerStart = 20;

const startsAllowed = 3;

const tapsAllowed = 3;

const personIdOf = (bot: string) => 9_000_000 + Number(bot);

export const makePerson = (
  client: StandInClient,
  bot: string,
  log: ProofLog
) => {
  const id = personIdOf(bot);
  let updateId = Math.floor(Date.now() / 1000);
  const sender = { id, is_bot: false, first_name: "Owner" };
  const chat = { id, type: "private" };

  const send = Effect.fnUntraced(function* send(body: object) {
    const hook = yield* client.hookOf(bot);
    updateId += 1;
    const answer = yield* askOverNetwork(hook.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(hook.secret === undefined
          ? {}
          : { "X-Telegram-Bot-Api-Secret-Token": hook.secret }),
      },
      body: JSON.stringify({ update_id: updateId, ...body }),
    });
    return answer.status;
  });

  const writeToBot = (text: string) =>
    send({
      message: {
        message_id: updateId + 1,
        date: Math.floor(Date.now() / 1000),
        chat,
        from: sender,
        text,
      },
    });

  const tap = ({ n, data }: { readonly n: number; readonly data: string }) =>
    send({
      callback_query: {
        id: `proof-${updateId}`,
        from: sender,
        message: {
          message_id: n,
          date: Math.floor(Date.now() / 1000),
          chat,
          text: "x",
        },
        chat_instance: "1",
        data,
      },
    });

  const answerChecks = 15;

  const tapUntilAnswered = Effect.fnUntraced(function* tapUntilAnswered(
    welcome: { readonly n: number; readonly data: string },
    text: string
  ) {
    for (let tapNumber = 1; tapNumber <= tapsAllowed; tapNumber += 1) {
      yield* tap(welcome);
      yield* Effect.sync(() =>
        log.note(`[person] tapped ${JSON.stringify(text)} (${tapNumber})`)
      );
      for (let check = 0; check < answerChecks; check += 1) {
        yield* Effect.sleep("1 second");
        if ((yield* client.sentAfter(bot, welcome.n)).length > 0) {
          return;
        }
      }
    }
    return yield* new WelcomeMissing({
      message: `Billy did not answer ${tapsAllowed} taps on the button.`,
    });
  });

  const claimWith = Effect.fnUntraced(function* claimWith(code: string) {
    const after = yield* client.lastEntryNumber;
    for (let start = 1; start <= startsAllowed; start += 1) {
      const status = yield* writeToBot(`/start ${code}`);
      yield* Effect.sync(() =>
        log.note(`[person] sent /start (${start}), status ${status}`)
      );
      for (let check = 0; check < welcomeChecksPerStart; check += 1) {
        const welcome = (yield* client.sentAfter(bot, after)).find(
          ({ button }) => button !== undefined
        );
        if (welcome?.button !== undefined) {
          return yield* tapUntilAnswered(
            { n: welcome.n, data: welcome.button.callback_data },
            welcome.button.text
          );
        }
        yield* Effect.sleep("1 second");
      }
    }
    return yield* new WelcomeMissing({
      message: `Billy sent no welcome message with a button to the stand-in after ${startsAllowed} times /start.`,
    });
  });

  return { claimWith };
};
