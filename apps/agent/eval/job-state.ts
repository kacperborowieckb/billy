import { count, inArray, isNotNull } from "drizzle-orm";
import { Effect } from "effect";

import { decodePendingApproval } from "../src/approval/pending-approval.ts";
import type { PendingApproval } from "../src/approval/pending-approval.ts";
import { pendingApprovals } from "../src/approval/pending-approvals-schema.ts";
import { toolNamesOfOffer } from "../src/approval/proposal.ts";
import {
  backgroundJobMessages,
  backgroundJobSteering,
  backgroundJobs,
} from "../src/background-job/background-job-schema.ts";
import { BackgroundJobs } from "../src/background-job/background-jobs.ts";
import { files } from "../src/file/file-schema.ts";
import { AgentStorage } from "../src/personal-agent/agent-storage.ts";
import type {
  ObservedBackgroundJob,
  ObservedJobCard,
  ObservedJobState,
} from "./eval-contract.ts";

const openCardStates = ["draft", "pending", "approved"] as const;

const isOpenCard = ({ state }: PendingApproval) =>
  openCardStates.some((open) => open === state);

const toolsOfCard = (card: PendingApproval) =>
  card.kind === "batch" || card.kind === "choice_proposal"
    ? toolNamesOfOffer(card.proposal)
    : [card.toolName];

const observedJobCard = (card: PendingApproval): ObservedJobCard => ({
  kind: card.kind,
  state: card.state,
  tools: toolsOfCard(card),
});

const jobCardsOf = Effect.gen(function* jobCardsOfEffect() {
  const { database } = yield* AgentStorage;
  const rows = yield* database.select().from(pendingApprovals);
  return rows
    .map((row) => decodePendingApproval(row))
    .filter(({ origin }) => origin._tag === "BackgroundJobRun");
});

const rowCount = (rows: readonly { readonly rows: number }[]) =>
  rows[0]?.rows ?? 0;

const observedJobsOf = Effect.gen(function* observedJobsOfEffect() {
  const { database } = yield* AgentStorage;
  const jobs = yield* BackgroundJobs;
  const waiting = new Set(
    (yield* jobs.running)
      .filter(({ waitsForOwner }) => waitsForOwner)
      .map(({ jobId }) => jobId)
  );
  const rows = yield* database
    .select({
      jobId: backgroundJobs.jobId,
      status: backgroundJobs.status,
      trustLevel: backgroundJobs.trustLevel,
      stepsDone: backgroundJobs.stepsDone,
      asksToKeepGoing: backgroundJobs.asksToKeepGoing,
    })
    .from(backgroundJobs);
  return rows.map((row): ObservedBackgroundJob => ({
    ...row,
    waitsForOwner: waiting.has(row.jobId) || row.asksToKeepGoing,
  }));
});

export const observeBackgroundJobs = Effect.gen(
  function* observeBackgroundJobsEffect() {
    const { database } = yield* AgentStorage;
    const backgroundJobsSeen = yield* observedJobsOf;
    const cards = yield* jobCardsOf;
    const jobState: ObservedJobState = {
      jobRows: backgroundJobsSeen.length,
      waitingMessages: rowCount(
        yield* database
          .select({ rows: count() })
          .from(backgroundJobMessages)
          .where(inArray(backgroundJobMessages.state, ["waiting", "sending"]))
      ),
      steeringMessages: rowCount(
        yield* database.select({ rows: count() }).from(backgroundJobSteering)
      ),
      jobFiles: rowCount(
        yield* database
          .select({ rows: count() })
          .from(files)
          .where(isNotNull(files.jobId))
      ),
      openJobCards: cards.filter(isOpenCard).length,
    };
    return {
      backgroundJobs: backgroundJobsSeen,
      jobCards: cards.map(observedJobCard),
      jobState,
    };
  }
);
