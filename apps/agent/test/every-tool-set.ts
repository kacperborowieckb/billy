import { env, runInDurableObject } from "cloudflare:test";
import { Effect, Option } from "effect";
import { vi } from "vitest";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import type { AgentTools } from "../src/model-gateway/agent-tool.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { agentToolServices } from "../src/personal-agent/agent-tool-services.ts";
import type { Burst } from "../src/personal-agent/burst.ts";
import type { OwnerMessageToolServices } from "../src/personal-agent/owner-message-tool-services.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { runFacts } from "../src/run-tools/run-facts.ts";
import type { RunFacts } from "../src/run-tools/run-facts.ts";
import type {
  ToolDeclaration,
  ToolRun,
} from "../src/run-tools/tool-declaration.ts";
import { toolsOfRun } from "../src/run-tools/tools-of-run.ts";
import { fakeTurnServicesOf } from "./worker.ts";

export const proactiveToolNames = [
  "call_mcp_tool",
  "close_open_loop",
  "find_files",
  "find_mcp_tools",
  "list_linked_notes",
  "list_open_loops",
  "list_schedules",
  "make_proposal",
  "read_file",
  "read_page",
  "run_script",
  "search_notes",
  "search_web",
  "set_schedule",
];

export const scheduledTaskToolNames = [
  "call_mcp_tool",
  "find_files",
  "find_mcp_tools",
  "list_linked_notes",
  "list_open_loops",
  "list_schedules",
  "log_work",
  "make_proposal",
  "read_file",
  "read_page",
  "read_work_log",
  "routines",
  "run_script",
  "search_notes",
  "search_web",
  "start_background_job",
];

export const jobToolNames = [
  "billy_pages",
  "call_mcp_tool",
  "capture_note",
  "change_routine",
  "close_open_loop",
  "complete_form_details",
  "find_files",
  "find_mcp_tools",
  "finish_job",
  "keep_working",
  "list_linked_notes",
  "list_open_loops",
  "offer_form",
  "read_file",
  "read_file_pages",
  "run_script",
  "save_job_file",
  "read_page",
  "run_browser_task",
  "search_notes",
  "search_web",
  "send_pictures",
  "set_schedule",
  "start_part",
  "triggers",
  "wait_until",
];

export const partToolNames = [
  "finish_part",
  "read_page",
  "run_browser_task",
  "search_web",
];

const burstOf = (forwardOrigin?: string): Burst => [
  {
    _tag: "OwnerMessage",
    eventId: "event-1",
    sequence: 1,
    receivedAt: "2026-11-21T09:00:00.000Z",
    state: "pending",
    channel: "telegram",
    channelUpdateId: "update-1",
    conversationId: "1",
    channelMessageId: "1",
    text: "hello",
    sentAt: "2026-11-21T09:00:00.000Z",
    ...(forwardOrigin === undefined ? {} : { forwardOrigin }),
  },
];

export const messageTools = (
  burst: Burst,
  services: OwnerMessageToolServices,
  declarations?: readonly ToolDeclaration[]
) =>
  toolsOfRun(
    {
      facts: runFacts.ownerMessage,
      eventId: burst[0].eventId,
      services,
      burst: Option.some(burst),
      answeredBurst: Option.some(burst),
    },
    declarations
  );

const longWork = {
  jobWork: {
    services: {} as never,
    scope: {
      jobId: "job-1",
      eventId: "job-1:1",
      deadlineAtMillis: 0,
      ownerWords: "hello",
      newestWords: { text: "" },
      approvedReads: [],
      trustLevel: () => "owner" as const,
      isJobRunning: Effect.succeed(true),
      isJobMoneySpent: Effect.succeed(false),
      onMessageWaits: vi.fn<() => void>(),
      hasFormCard: () => false,
    },
  },
  jobStep: {} as never,
  pageResearch: {} as never,
  cards: {} as never,
};

export const runOf = (
  facts: RunFacts,
  services: OwnerMessageToolServices
): ToolRun => {
  const burst = facts.owner.includes("wrote a message")
    ? Option.some(burstOf())
    : Option.none<Burst>();
  return {
    ...longWork,
    ...(facts.hasWorkLog === true
      ? {
          workLogRun: {
            subject: { kind: "schedule", id: "schedule-1" },
            runId: "event-1",
          },
        }
      : {}),
    ...(facts.forGoal === true
      ? {
          goalFinish: {
            kind: "research" as const,
            offersWatch: true,
            refusalOf: () => Effect.succeed(Option.none()),
          },
        }
      : {}),
    facts,
    eventId: "event-1",
    services,
    burst,
    answeredBurst: burst,
  };
};

const { approvedCall: _runsWithNoModel, ...factsOfModelRuns } = runFacts;

const ownerId = OwnerIdSchema.make("every-tool-set-owner");

export const everyToolSet = async (
  declarations?: readonly ToolDeclaration[]
): Promise<Record<string, AgentTools>> =>
  runInDurableObject(
    await personalAgentFor(env.PERSONAL_AGENT, ownerId),
    (instance) =>
      instance.runtime.runPromise(
        Effect.gen(function* everyToolSetEffect() {
          const services = {
            ...(yield* agentToolServices),
            behavior: defaultBehaviorConfig,
          };
          return {
            ...Object.fromEntries(
              Object.entries(factsOfModelRuns).map(([kind, facts]) => [
                kind,
                toolsOfRun(runOf(facts, services), declarations),
              ])
            ),
            forwardedMessage: messageTools(
              burstOf("Ana"),
              services,
              declarations
            ),
          };
        }).pipe(Effect.provide(fakeTurnServicesOf(ownerId)))
      )
  );
