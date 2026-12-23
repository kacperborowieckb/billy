import { Effect, Layer, Option } from "effect";

import type {
  AgentState,
  SeedRequest,
  SeedResponse,
} from "../../eval/eval-contract.ts";
import { observeOwnerState, seedOwnerState } from "../../eval/owner-state.ts";
import { browserTaskSystemText } from "../../src/browser-task/browser-task-prompt.ts";
import { Files } from "../../src/file/files.ts";
import { ModelGateway } from "../../src/model-gateway/model-gateway.ts";
import type {
  ModelReply,
  ModelRequest,
} from "../../src/model-gateway/model-gateway.ts";
import type { OwnerId } from "../../src/owner-id.ts";
import {
  PersonalAgent,
  personalAgentFor,
} from "../../src/personal-agent/personal-agent.ts";
import { liveTurnServices } from "../../src/personal-agent/turn-services.ts";
import type { LookUpEvidence, SeenMove } from "./look-up-contract.ts";

type KeepMove = (move: SeenMove) => Promise<void>;

const seenMovePrefix = "look-up-move:";

const viewOf = ({ messages }: ModelRequest) => {
  const content = messages[0]?.content ?? "";
  const parts = typeof content === "string" ? [] : content;
  return {
    view:
      typeof content === "string"
        ? content
        : parts
            .map((part) => (part.type === "text" ? part.text : ""))
            .join("\n"),
    hasScreenshot: parts.some(({ type }) => type === "file"),
  };
};

const seenMoveOf = (
  request: ModelRequest,
  { endedWith: [call], text, usage }: ModelReply,
  askedAt: number
): SeenMove => ({
  askedAt,
  answeredAt: Date.now(),
  ...viewOf(request),
  move: call === undefined ? null : { name: call.name, input: call.input },
  text,
  inputTokens: usage.inputTokens ?? null,
  outputTokens: usage.outputTokens ?? null,
  costUsd: usage.costUsd ?? null,
});

const gatewayThatKeepsMoves = (keep: KeepMove) =>
  Layer.effect(
    ModelGateway,
    Effect.map(ModelGateway, (gateway) => ({
      ...gateway,
      generate: (request: ModelRequest) =>
        Effect.suspend(() => {
          const askedAt = Date.now();
          return gateway
            .generate(request)
            .pipe(
              Effect.tap((reply) =>
                request.system === browserTaskSystemText
                  ? Effect.promise(() =>
                      keep(seenMoveOf(request, reply, askedAt))
                    )
                  : Effect.void
              )
            );
        }),
    }))
  );

const picturesOfJob = (jobId: string) =>
  Files.use((files) =>
    Effect.flatMap(files.picturesOfJob(jobId), (pictures) =>
      Effect.forEach(pictures, ({ fileId, version, name, extract }) =>
        Effect.map(files.bytesOf(fileId, version), (bytes) => ({
          name,
          caption: extract ?? "",
          bytes: Option.getOrElse(bytes, () => new Uint8Array()),
        }))
      )
    )
  ).pipe(Effect.orDie);

export class LookUpPersonalAgent extends PersonalAgent {
  protected override readonly turnServices = (env: Env, ownerId: OwnerId) =>
    gatewayThatKeepsMoves((move) => this.keepMove(move)).pipe(
      Layer.provideMerge(liveTurnServices(env, ownerId))
    );

  seed(request: SeedRequest): Promise<SeedResponse> {
    return this.runtime.runPromise(seedOwnerState(request));
  }

  observe(): Promise<AgentState> {
    return this.runtime.runPromise(observeOwnerState);
  }

  async evidence(): Promise<LookUpEvidence> {
    const { backgroundJobs } = await this.observe();
    const kept = await this.ctx.storage.list<SeenMove>({
      prefix: seenMovePrefix,
    });
    return {
      moves: [...kept.values()],
      pictures: await this.runtime
        .runPromise(
          Effect.forEach(backgroundJobs, ({ jobId }) => picturesOfJob(jobId))
        )
        .then((pictures) => pictures.flat()),
    };
  }

  private keepMove(move: SeenMove) {
    return this.ctx.storage.put(
      `${seenMovePrefix}${String(move.askedAt).padStart(15, "0")}`,
      move
    );
  }
}

export const lookUpPersonalAgentFor = (env: Env, ownerId: OwnerId) =>
  personalAgentFor(
    env.PERSONAL_AGENT as unknown as DurableObjectNamespace<LookUpPersonalAgent>,
    ownerId
  );
