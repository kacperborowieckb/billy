import { randomInt } from "node:crypto";
import { existsSync, rmdirSync } from "node:fs";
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
import { createCleanupReport, settle } from "./cleanup-report.ts";
import type { CleanupReport } from "./cleanup-report.ts";
import { pointCloneAtStandIn, putClone } from "./clone.ts";
import { LeftBehind } from "./left-behind.ts";
import {
  findApplicationId,
  instanceResourceNamesOf,
  waitForNoLeftovers,
} from "./leftovers.ts";
import { retryOnNetworkFailure } from "./network-retry.ts";
import { NotOwned } from "./not-owned.ts";
import { makePerson } from "./person.ts";
import { createProofLog } from "./proof-log.ts";
import type { ProofLog } from "./proof-log.ts";
import type { ResourceLists } from "./resource-lists.ts";
import {
  differenceOf,
  linesNaming,
  readResourceLists,
  renderDifference,
  renderLists,
  withoutSnapshots,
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

const ownedFoldersOf = (api: AccountApi, instance: string) => [
  instanceFolderOf(api.account.id, instance),
  nodePath.join(proofFolder, instance),
  nodePath.join(proofFolder, `${instance}.stand-in`),
];

const refuseWhatIsNotAbsent = ({
  instance,
  before,
  folders,
}: {
  readonly instance: string;
  readonly before: ResourceLists;
  readonly folders: readonly string[];
}) => {
  const found = [
    ...linesNaming(before, [
      ...instanceResourceNamesOf(instance),
      standInNameOf(instance),
    ]),
    ...folders.filter((folder) => existsSync(folder)),
  ];
  return found.length === 0
    ? Effect.void
    : Effect.fail(
        new NotOwned({
          message: `The account or this computer has these already, so this run does not own them. Nothing was made.\n${found.join("\n")}`,
        })
      );
};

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

interface RunState {
  applicationId: Option.Option<string>;
  readonly deleteLeft: string[];
}

const reinspectionsOfLeftovers = 2;

const lateListChecks = 6;

const removeInstanceAtTheEnd = ({
  api,
  instance,
  report,
  accountFolderExisted,
}: {
  readonly api: AccountApi;
  readonly instance: string;
  readonly report: CleanupReport;
  readonly accountFolderExisted: boolean;
}) => {
  const accountFolder = nodePath.dirname(
    instanceFolderOf(api.account.id, instance)
  );
  return Effect.addFinalizer(() =>
    settle(
      report,
      `The Instance ${instance} is not fully removed`,
      deleteInstance({
        api,
        instance,
        folder: instanceFolderOf(api.account.id, instance),
        askForName: () => Effect.succeed(instance),
      }).pipe(
        retryOnNetworkFailure,
        Effect.repeat({
          schedule: Schedule.spaced("5 seconds"),
          times: reinspectionsOfLeftovers,
          until: (isRemoved) => isRemoved,
        }),
        Effect.flatMap((isRemoved) =>
          isRemoved
            ? Effect.void
            : Effect.fail(
                new LeftBehind({
                  message: "Parts are left, see the lines above.",
                })
              )
        )
      )
    ).pipe(
      Effect.andThen(
        settle(
          report,
          `The folder ${accountFolder} is not removed`,
          Effect.try(() => {
            if (!accountFolderExisted && existsSync(accountFolder)) {
              rmdirSync(accountFolder);
            }
          })
        )
      )
    )
  );
};

const runProof = ({
  api,
  instance,
  log,
  report,
  accountFolderExisted,
  state,
}: {
  readonly api: AccountApi;
  readonly instance: string;
  readonly log: ProofLog;
  readonly report: CleanupReport;
  readonly accountFolderExisted: boolean;
  readonly state: RunState;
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
      report,
    });
    const folder = nodePath.join(proofFolder, instance);
    yield* putClone({ folder, log, report });
    yield* pointCloneAtStandIn(folder, standIn.url);
    yield* removeInstanceAtTheEnd({
      api,
      instance,
      report,
      accountFolderExisted,
    });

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
    state.applicationId = yield* findApplicationId(api, instance);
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
      /is deleted\./u,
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
    const left = yield* waitForNoLeftovers(api, {
      names: instanceResourceNamesOf(instance),
      applicationId: state.applicationId,
      folders: [instanceFolderOf(api.account.id, instance)],
      checks: lateListChecks,
    });
    state.deleteLeft.push(...left);
  }).pipe(Effect.scoped);

const readListsUntilTheyAreBack = (api: AccountApi, before: ResourceLists) =>
  readResourceLists(api).pipe(
    Effect.map((after) => ({
      differences: differenceOf(
        withoutSnapshots(before),
        withoutSnapshots(after)
      ),
    })),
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
  const api = yield* openAccount(token, askForAccount).pipe(
    retryOnNetworkFailure
  );
  log.hide(api.account.id);
  log.hide(api.account.name);
  log.note(`[proof] account ${api.account.name}, Instance ${instance}`);
  const before = yield* readResourceLists(api);
  log.note(`[proof] lists before:\n${renderLists(before)}`);

  const accountFolderExisted = existsSync(
    nodePath.dirname(instanceFolderOf(api.account.id, instance))
  );
  yield* refuseWhatIsNotAbsent({
    instance,
    before,
    folders: ownedFoldersOf(api, instance),
  });
  const report = createCleanupReport(log);
  const state: RunState = { applicationId: Option.none(), deleteLeft: [] };
  const outcome = yield* Effect.exit(
    runProof({ api, instance, log, report, accountFolderExisted, state })
  );

  const accountFolder = nodePath.dirname(
    instanceFolderOf(api.account.id, instance)
  );
  const handList = yield* waitForNoLeftovers(api, {
    names: [...instanceResourceNamesOf(instance), standInNameOf(instance)],
    applicationId: state.applicationId,
    folders: [
      ...ownedFoldersOf(api, instance),
      ...(accountFolderExisted ? [] : [accountFolder]),
    ],
    checks: listChecksAfterTheRun,
  });
  const { differences } = yield* readListsUntilTheyAreBack(api, before);
  const complaints = [
    ...(outcome._tag === "Failure" ? [Cause.pretty(outcome.cause)] : []),
    ...(state.deleteLeft.length > 0
      ? [`./billy delete left: ${state.deleteLeft.join("; ")}`]
      : []),
    ...(report.problems.length > 0
      ? [`A cleanup step failed:\n${report.problems.join("\n")}`]
      : []),
    ...(handList.length > 0
      ? [
          `Still there after the cleanup, remove by hand:\n${handList.join("\n")}`,
        ]
      : []),
    ...(differences.length > 0
      ? [`The lists differ:\n${renderDifference(differences)}`]
      : []),
  ];
  if (complaints.length > 0) {
    return yield* new ProofStepFailed({ message: complaints.join("\n\n") });
  }
  log.note("[proof] the lists after the run equal the lists before");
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
