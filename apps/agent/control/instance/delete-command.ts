import { Console, Effect } from "effect";
import { Command, Prompt } from "effect/cli";

import { logInToCloudflare } from "../cloudflare/cloudflare-login.ts";
import { askForAccount, openAccount } from "../cloudflare/open-account.ts";
import { exitWithFailureWhen } from "../exit-code.ts";
import { deleteInstance } from "./delete-instance.ts";
import { nameQuestion } from "./delete-texts.ts";
import { instanceFolderOf } from "./instance-folder.ts";
import { instanceNameFlag } from "./instance-names.ts";

const askForName = (instance: string) =>
  Prompt.run(Prompt.String({ message: nameQuestion(instance) }));

export const deleteCommand = Command.make(
  "delete",
  { name: instanceNameFlag },
  ({ name }) =>
    Effect.gen(function* deleteCommandEffect() {
      const token = yield* logInToCloudflare;
      const api = yield* openAccount(token, askForAccount);
      yield* Console.log("Reading the account...");
      const isDeleted = yield* deleteInstance({
        api,
        instance: name,
        folder: instanceFolderOf(api.account.id, name),
        askForName,
      });
      yield* exitWithFailureWhen(!isDeleted);
    }).pipe(
      Effect.catchTag("QuitError", () =>
        Console.log("Nothing was deleted.").pipe(
          Effect.andThen(exitWithFailureWhen(true))
        )
      )
    )
).pipe(
  Command.withDescription(
    "Delete one Instance from a Cloudflare account with all its resources. It shows each resource first and changes nothing before you type the name of the Instance."
  )
);
