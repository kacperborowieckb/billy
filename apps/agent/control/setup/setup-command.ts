import { Console, Effect } from "effect";
import { Command } from "effect/cli";

import { logInToCloudflare } from "../cloudflare/cloudflare-login.ts";
import { askForAccount, openAccount } from "../cloudflare/open-account.ts";
import { exitWithFailureWhen } from "../exit-code.ts";
import { instanceFolderOf } from "../instance/instance-folder.ts";
import { instanceNameFlag } from "../instance/instance-names.ts";
import { cleanUpWhenTerminalCloses } from "./clean-up-when-terminal-closes.ts";
import { cloudflareFailuresWithNextStep } from "./next-step.ts";
import { setupInstance } from "./setup-instance.ts";
import { terminalQuestions } from "./setup-questions.ts";
import { commandsOf } from "./setup-texts.ts";

const stopWith = (message: string) =>
  Console.error(message).pipe(Effect.andThen(exitWithFailureWhen(true)));

export const setupCommand = Command.make(
  "setup",
  { name: instanceNameFlag },
  ({ name }) =>
    Effect.gen(function* setupCommandEffect() {
      yield* cleanUpWhenTerminalCloses;
      const token = yield* logInToCloudflare;
      const api = yield* openAccount(token, askForAccount).pipe(
        Effect.catchTags(cloudflareFailuresWithNextStep(name))
      );
      yield* Console.log(
        `Setting up the Instance ${name} in the Cloudflare account ${api.account.name}.`
      );
      yield* setupInstance({
        api,
        instance: name,
        folder: instanceFolderOf(api.account.id, name),
        questions: terminalQuestions,
      });
    }).pipe(
      Effect.catchTag("QuitError", () =>
        stopWith(
          `\nSetup stopped. Run ${commandsOf(name).setup} again to go on.`
        )
      ),
      Effect.catchTag(
        [
          "SetupFailed",
          "WorkerIsNotBilly",
          "CloudflareLoginFailed",
          "NoCloudflareAccount",
        ],
        ({ message }) => stopWith(`\n${message}`)
      )
    )
).pipe(
  Command.withDescription(
    "Make one Instance in a Cloudflare account: check each value, make the resources, deploy the Worker, connect the Telegram bot, and wait until the first Owner has the first message of Billy."
  )
);
