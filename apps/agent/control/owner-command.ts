import { Console, Effect, Option } from "effect";
import { Command, Flag } from "effect/cli";

import {
  addOwner,
  localWorkerUrl,
  operatorTokenFor,
  operatorTokenSource,
  renderAddedOwner,
} from "./operator.ts";

const ownerAdd = Command.make(
  "add",
  {
    telegramUser: Flag.Int("telegram-user").pipe(
      Flag.withDescription(
        "The Owner's Telegram user id. Without it, the Owner has no Channel Identity and uses only the app: pair a Device with device pair --owner."
      ),
      Flag.optional
    ),
    url: Flag.String("url").pipe(
      Flag.withDescription("The Worker URL"),
      Flag.withDefault(localWorkerUrl)
    ),
  },
  ({ telegramUser, url }) =>
    Effect.gen(function* ownerAddCommand() {
      const token = yield* operatorTokenFor(url);
      const owner = yield* addOwner({
        workerUrl: url,
        token,
        telegramUserId: Option.getOrUndefined(telegramUser),
      });
      yield* Console.log(renderAddedOwner(owner));
    })
).pipe(
  Command.withDescription(
    `Add the Owner, and their Telegram identity when --telegram-user is given, through the Worker's Operator route, which writes through the Directory. ${operatorTokenSource}`
  )
);

export const owner = Command.make("owner").pipe(
  Command.withDescription("Manage the Owners of an Instance"),
  Command.withSubcommands([ownerAdd])
);
