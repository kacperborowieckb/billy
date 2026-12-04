import { Console, Effect, Option } from "effect";
import { Command, Flag } from "effect/cli";

import {
  instanceUrlOf,
  makePairingCode,
  renderPairingCode,
} from "./device-pairing.ts";
import { localWorkerUrl, operatorToken } from "./operator.ts";

const devicePair = Command.make(
  "pair",
  {
    owner: Flag.String("owner").pipe(Flag.withDescription("The Owner Id")),
    url: Flag.String("url").pipe(
      Flag.withDescription("The Worker URL"),
      Flag.withDefault(localWorkerUrl)
    ),
    instanceUrl: Flag.String("instance-url").pipe(
      Flag.withDescription(
        "The Instance URL that the app opens, as an origin. The default is --url. For a local Worker and an iPhone, give an address that the phone can reach, for example http://192.168.1.20:8787."
      ),
      Flag.optional
    ),
  },
  ({ owner: ownerId, url, instanceUrl }) =>
    Effect.gen(function* devicePairCommand() {
      const target = yield* instanceUrlOf(
        Option.getOrElse(instanceUrl, () => url)
      );
      const token = yield* operatorToken;
      const pairingCode = yield* makePairingCode({
        workerUrl: url,
        token,
        ownerId,
      });
      yield* Console.log(renderPairingCode(target, pairingCode));
    })
).pipe(
  Command.withDescription(
    "Make a one-time pairing code for an Owner through the Worker's Operator route, and print it as a link and a QR code for the Billy app. The code is valid for 10 minutes. Reads OPERATOR_TOKEN from the environment or .dev.vars."
  )
);

export const device = Command.make("device").pipe(
  Command.withDescription("Manage the Devices of the Owners of an Instance"),
  Command.withSubcommands([devicePair])
);
