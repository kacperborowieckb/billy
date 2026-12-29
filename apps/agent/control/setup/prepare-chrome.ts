import { Console, Effect, Option, Schema } from "effect";

import {
  ChromeStateSchema,
  OperatorFailureSchema,
} from "../../src/edge/operator-contract.ts";
import { fetchText } from "../cloudflare/cloudflare-request.ts";
import type { OperatorInstance } from "../operator-request.ts";
import { untilNewAddressAnswers } from "./instance-connection.ts";
import { SetupFailed } from "./setup-failed.ts";
import {
  chromeFailedText,
  chromeStartsText,
  chromeTexts,
} from "./setup-texts.ts";

const decodeState = Schema.decodeUnknownOption(
  Schema.fromJsonString(ChromeStateSchema)
);

const decodeFailure = Schema.decodeUnknownOption(
  Schema.fromJsonString(OperatorFailureSchema)
);

const reasonOf = (status: number, text: string) =>
  Option.match(decodeFailure(text), {
    onNone: () => `Billy did not make his Chrome ready (${status}).`,
    onSome: ({ error }) => error,
  });

const askForChrome = ({ workerUrl, token }: OperatorInstance) =>
  fetchText(new URL("/operator/chrome/prepare", workerUrl), {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });

export const prepareChrome = Effect.fnUntraced(function* prepareChrome(
  instance: OperatorInstance,
  setupCommand: string
) {
  yield* Console.log(chromeStartsText);
  const { status, text } = yield* askForChrome(instance).pipe(
    Effect.retry({ times: 4 }),
    Effect.repeat({
      schedule: untilNewAddressAnswers,
      while: (answer) => answer.status === 404,
    }),
    Effect.mapError(
      () => new SetupFailed({ message: chromeFailedText(setupCommand) })
    )
  );
  const state = decodeState(text);
  if (status !== 200 || Option.isNone(state)) {
    return yield* new SetupFailed({
      message: `${reasonOf(status, text)}\n\n${chromeFailedText(setupCommand)}`,
    });
  }
  yield* Console.log(chromeTexts[state.value.chrome]);
});
