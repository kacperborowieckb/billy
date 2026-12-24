import { Console, Effect } from "effect";

import type { temporarySecrets } from "../local-worker.ts";
import { addOwner, renderAddedOwner } from "../operator.ts";
import { readFlowObservation } from "./flow-observation.ts";
import { flowOwner } from "./flow-owner.ts";
import type { LocalFakes } from "./flow-owner.ts";
import type { FlowRun } from "./flow-run.ts";
import { changeFlowTool } from "./flow-tool-change.ts";

export const flowRunFor = ({
  workerUrl,
  secrets,
  fakes,
}: {
  readonly workerUrl: URL;
  readonly secrets: ReturnType<typeof temporarySecrets>;
  readonly fakes: LocalFakes;
}) =>
  Effect.fnUntraced(function* flowRunOf(telegramUserId: number) {
    const token = secrets.OPERATOR_TOKEN;
    const { origin } = workerUrl;
    const added = yield* addOwner({ workerUrl: origin, token, telegramUserId });
    yield* Console.log(renderAddedOwner(added));
    const owner = yield* flowOwner({
      workerUrl,
      webhookSecret: secrets.TELEGRAM_WEBHOOK_SECRET,
      telegramUserId,
      fakes,
    });
    const operator = { workerUrl, token, ownerId: added.ownerId };
    const run: FlowRun = {
      owner,
      workerUrl,
      botToken: secrets.TELEGRAM_BOT_TOKEN,
      telegramUserId,
      device: { ...operator, workerUrl: origin },
      observe: readFlowObservation(operator),
      reviews: fakes.reviews,
      modelCallCount: () => fakes.modelCalls().length,
      changeTool: (tool) => changeFlowTool({ ...operator, tool }),
    };
    return run;
  });
