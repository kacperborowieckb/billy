import { randomInt } from "node:crypto";
import { rmdirSync } from "node:fs";
import nodePath from "node:path";

import { Cause, Data, Effect, Option, Schedule } from "effect";
import { Command, Flag } from "effect/cli";

import type { AccountApi } from "../cloudflare/cloudflare-api.ts";
import { logInToCloudflare } from "../cloudflare/cloudflare-login.ts";
import { askForAccount, openAccount } from "../cloudflare/open-account.ts";
import { exitWithFailureWhen } from "../exit-code.ts";
import { deleteInstance } from "../instance/delete-instance.ts";
import { nameQuestion } from "../instance/delete-texts.ts";
import { instanceFolderOf } from "../instance/instance-folder.ts";
import { repositoryRoot } from "../workspace.ts";
import { pointCloneAtStandIn, putClone } from "./clone.ts";
import { retryOnNetworkFailure } from "./network-retry.ts";
import { makePerson } from "./person.ts";
import { createProofLog } from "./proof-log.ts";
import type { ProofLog } from "./proof-log.ts";
import type { ResourceLists } from "./resource-lists.ts";
import {
  differenceOf,
  readResourceLists,
  renderDifference,
  renderLists,
} from "./resource-lists.ts";
import { standInClientOf } from "./stand-in-client.ts";
import { putStandIn } from "./stand-in.ts";
import { runInTerminal } from "./terminal-session.ts";
import {
  checkThrowawayName,
  newThrowawayName,
  standInNameOf,
} from "./throwaway-names.ts";

const proofFolder = nodePath.join(repositoryRoot, ".scratch", "setup-proof");

const botNumberBase = 100_000;

const botNumberRange = 900_000;

class ProofStepFailed extends Data.TaggedError("ProofStepFailed")<{
  readonly message: string;
}> {}

const listChecksAfterTheRun = 24;

const claimLinkPattern = /start=(?<code>claim_[\w-]{20,})/u;

const endsWell = Effect.fnUntraced(function* endsWell<E, R>(
  step: string,
  expected: RegExp,
  run: Effect.Effect<{ readonly exitCode: number; readonly text: string }, E, R>
) {
  const { exitCode, text } = yield* run;
  if (exitCode !== 0 || !expected.test(text)) {
    return yield* new ProofStepFailed({
      message: `${step} ended with exit code ${exitCode} and not with ${expected}.`,
    });
  }
});

const removeInstanceAtTheEnd = ({
  api,
  instance,
  log,
}: {
  readonly api: AccountApi;
  readonly instance: string;
  readonly log: ProofLog;
}) =>
  Effect.addFinalizer(() =>
    deleteInstance({
      api,
      instance,
      folder: instanceFolderOf(api.account.id, instance),
      askForName: () => Effect.succeed(instance),
    }).pipe(
      retryOnNetworkFailure,
      Effect.tap((isRemoved) =>
        Effect.sync(() =>
          log.note(
            isRemoved
              ? `[proof] nothing of ${instance} is left`
              : `[proof] something of ${instance} is left`
          )
        )
      ),
      Effect.tapCause((cause) =>
        Effect.sync(() => log.note(`[proof] ${Cause.pretty(cause)}`))
      ),
      Effect.ignore,
      Effect.andThen(
        Effect.try(() =>
          rmdirSync(
            nodePath.dirname(instanceFolderOf(api.account.id, instance))
          )
        ).pipe(Effect.ignore)
      )
    )
  );

const runProof = ({
  api,
  instance,
  log,
}: {
  readonly api: AccountApi;
  readonly instance: string;
  readonly log: ProofLog;
}) =>
  Effect.gen(function* runProofEffect() {
    const bot = String(botNumberBase + randomInt(botNumberRange));
    const botToken = `${bot}:stand-in-${bot}`;
    log.hide(botToken);
    const standIn = yield* putStandIn({
      api,
      name: standInNameOf(instance),
      configFolder: nodePath.join(proofFolder, `${instance}.stand-in`),
      log,
    });
    const folder = nodePath.join(proofFolder, instance);
    yield* putClone({ folder, log });
    yield* pointCloneAtStandIn(folder, standIn.url);
    yield* removeInstanceAtTheEnd({ api, instance, log });

    const person = makePerson(standInClientOf(standIn), bot, log);
    const setupReactions = [
      {
        when: /The bot token/u,
        asksAgainAfter: /did not answer|does not know this token/u,
        react: () => Effect.succeed(`${botToken}\r`),
      },
      { when: /How does Billy pay/u, react: () => Effect.succeed("\r") },
      {
        when: /The Anthropic API key/u,
        react: () => Effect.succeed("stand-in-key\r"),
      },
      {
        when: claimLinkPattern,
        react: ({ groups }: RegExpExecArray) =>
          person.claimWith(groups?.["code"] ?? "").pipe(Effect.as(undefined)),
      },
    ];
    const setup = runInTerminal({
      command: ["./billy", "setup", "--name", instance],
      folder,
      reactions: setupReactions,
      log,
    });

    yield* endsWell("The first setup", /Billy is alive/u, setup);
    yield* endsWell(
      "The second setup",
      /Billy is (?:up to date|updated)/u,
      runInTerminal({
        command: ["./billy", "setup", "--name", instance],
        folder,
        reactions: setupReactions,
        log,
      })
    );
    yield* endsWell(
      "The delete",
      /./u,
      runInTerminal({
        command: ["./billy", "delete", "--name", instance],
        folder,
        reactions: [
          {
            when: new RegExp(nameQuestion(instance), "u"),
            react: () => Effect.succeed(`${instance}\r`),
          },
        ],
        log,
      })
    );
  }).pipe(Effect.scoped);

const readListsUntilTheyAreBack = (api: AccountApi, before: ResourceLists) =>
  readResourceLists(api).pipe(
    Effect.map((after) => ({ differences: differenceOf(before, after) })),
    Effect.repeat({
      schedule: Schedule.spaced("5 seconds"),
      times: listChecksAfterTheRun,
      until: ({ differences }) => differences.length === 0,
    })
  );

const proof = Effect.fnUntraced(function* proof(
  requestedName: Option.Option<string>
) {
  const instance = yield* checkThrowawayName(
    Option.getOrElse(requestedName, newThrowawayName)
  );
  const log = createProofLog(nodePath.join(proofFolder, `${instance}.log`));
  const token = yield* logInToCloudflare;
  const api = yield* openAccount(token, askForAccount);
  log.hide(api.account.id);
  log.hide(api.account.name);
  log.note(`[proof] account ${api.account.name}, Instance ${instance}`);
  const before = yield* readResourceLists(api);
  log.note(`[proof] lists before:\n${renderLists(before)}`);

  const outcome = yield* Effect.exit(runProof({ api, instance, log }));

  const { differences } = yield* readListsUntilTheyAreBack(api, before);
  if (differences.length > 0) {
    log.note(`[proof] the lists differ:\n${renderDifference(differences)}`);
  } else {
    log.note("[proof] the lists after the run equal the lists before");
  }
  if (outcome._tag === "Failure") {
    return yield* new ProofStepFailed({ message: Cause.pretty(outcome.cause) });
  }
  if (differences.length > 0) {
    return yield* new ProofStepFailed({
      message: "The account has other resources than before the run.",
    });
  }
  log.note("[proof] passed");
});

export const setupProofCommand = Command.make(
  "setup-proof",
  {
    name: Flag.String("name").pipe(
      Flag.withDescription(
        "The name of the throwaway Instance. It must start with billy-test-. Without it, the command makes a new name."
      ),
      Flag.optional
    ),
  },
  ({ name }) =>
    proof(name).pipe(
      Effect.catchCauseIf(
        (cause) => !Cause.hasInterruptsOnly(cause),
        (cause) =>
          Effect.sync(() => console.error(Cause.pretty(cause))).pipe(
            Effect.andThen(exitWithFailureWhen(true))
          )
      )
    )
).pipe(
  Command.withDescription(
    "Prove ./billy setup against a real Cloudflare account, with no Telegram bot and no model key. It saves the lists of the resources of the account, deploys a stand-in Worker for Telegram and Anthropic under a billy-test- name, clones this repository into .scratch/setup-proof, runs setup in a pseudo-terminal and plays the person (bot token, claim tap), runs setup again and then delete, and removes everything that it made. It exits with 1 when a step fails or when the lists after the run differ from the lists before. The Instance name must start with billy-test-. It needs the wrangler login and the Linux script command."
  )
);
