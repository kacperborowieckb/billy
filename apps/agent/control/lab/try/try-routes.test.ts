import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import nodePath from "node:path";

import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";

import type { Moment } from "../../../src/lab/lab-run-schema.ts";
import type {
  TryPlan,
  TryProgress,
  TryRequest,
  Variant,
} from "../../../src/lab/try-schema.ts";
import { configuredModelRoutes } from "../../model-routes-config.ts";
import type { LabRoutes } from "../lab-route.ts";
import { startRecordedGateway } from "./recorded-gateway.ts";
import type {
  GatewayAnswer,
  SentBody,
  SentRequest,
} from "./recorded-gateway.ts";
import { tryRoutes } from "./try-routes.ts";

const gatewayToken = "made-up-gateway-token";

const programLimitMillis = 60_000;

const inputSchema = { type: "object", properties: {} };

const toolOf = (name: string, description: string, deferred?: true) => ({
  type: "function" as const,
  name,
  description,
  inputSchema,
  ...(deferred === undefined ? {} : { deferred }),
});

const oldSystem =
  "You are Billy.\nBe short.\nSchedules:\n- send_letter: sends a letter";

const chatMoment: Moment = {
  step: 1,
  modelId: configuredModelRoutes().primary.model,
  reasoningEffort: "medium",
  system: { content: oldSystem, marks: [] },
  toolDefinitions: {
    content: [
      toolOf("load_tools", "Load tools"),
      toolOf("delete_note", "Delete a note"),
      toolOf("send_letter", "Send a letter", true),
    ],
    marks: [],
  },
  messages: [
    {
      section: "tail",
      content: [{ role: "user", content: "Tell Anna that I am late." }],
      marks: [],
    },
  ],
};

const noChange: Variant = {
  system: null,
  changedTools: [],
  addedTools: [],
  removedTools: [],
  modelId: null,
  reasoningEffort: null,
};

const requestOf = (changes: Partial<TryRequest> = {}): TryRequest => ({
  moments: [{ name: "A late evening", kind: "reply", moment: chatMoment }],
  variant: noChange,
  namedModels: [],
  runsPerSide: 1,
  ...changes,
});

const noInstance = { workerUrl: "", token: "", ownerId: "" };

const callerOf =
  (routes: LabRoutes) =>
  async <Answer>(
    route: keyof LabRoutes & string,
    {
      query = {},
      body,
    }: { query?: Record<string, string>; body?: unknown } = {}
  ) => {
    const answer = await routes[route]?.(
      noInstance,
      new URLSearchParams(query),
      JSON.stringify(body ?? {})
    );
    return {
      status: answer?.status,
      text: answer?.json ?? "",
      value: JSON.parse(answer?.json ?? "null") as Answer,
    };
  };

type Call = ReturnType<typeof callerOf>;

interface OpenLab {
  readonly call: Call;
  readonly requests: readonly SentRequest[];
  readonly momentsFolder: string;
  readonly reopened: () => Call;
}

const withFolder = async (use: (folder: string) => Promise<void>) => {
  const folder = mkdtempSync(nodePath.join(tmpdir(), "billy-lab-try-"));
  try {
    await use(folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
};

const withLab = (
  answerTo: (body: SentBody) => GatewayAnswer | Promise<GatewayAnswer>,
  use: (lab: OpenLab) => Promise<void>
) =>
  withFolder((folder) =>
    Effect.runPromise(
      Effect.gen(function* withLabEffect() {
        const { url, requests } = yield* startRecordedGateway(answerTo);
        const momentsFolder = nodePath.join(folder, "moments");
        const open = () =>
          callerOf(
            tryRoutes({
              access: {
                isFake: true,
                gateway: {
                  url,
                  token: gatewayToken,
                  gatewayId: "assistant",
                  billing: "byok",
                },
                routes: configuredModelRoutes(),
              },
              momentsFolder,
            })
          );
        yield* Effect.promise(() =>
          use({ call: open(), requests, momentsFolder, reopened: open })
        );
      }).pipe(Effect.scoped)
    )
  );

const planOf = async (call: Call, request: TryRequest) => {
  const { value } = await call<TryPlan>("POST /api/try-plan", {
    body: request,
  });
  return value;
};

const ended = (call: Call, id: string) =>
  vi.waitFor(
    async () => {
      const { value } = await call<TryProgress>("GET /api/try", {
        query: { id },
      });
      expect(["finished", "stopped"]).toContain(value.state);
      return value;
    },
    { timeout: programLimitMillis, interval: 50 }
  );

const tried = async (call: Call, request: TryRequest) => {
  const { id } = await planOf(call, request);
  await call("POST /api/try-start", { body: { id } });
  return ended(call, id);
};

describe("a try of Billy Lab", () => {
  it(
    "sends the changes of the Variant and nothing else, for each run of each side",
    async () => {
      const variant = {
        ...noChange,
        system: oldSystem.replace("Be short.", "Be warm."),
        changedTools: [toolOf("delete_note", "Delete one note for good")],
      };
      await withLab(
        ({ system }) => ({
          text: system[0]?.text.includes("warm") === true ? "Warm" : "Short",
        }),
        async ({ call, requests }) => {
          const progress = await tried(
            call,
            requestOf({ variant, runsPerSide: 2 })
          );

          const bodies = requests.map(({ body }) => body);
          const isNew = ({ system }: SentBody) =>
            system[0]?.text === variant.system;
          const [newBody, ...otherNew] = bodies.filter(isNew);
          const [oldBody, ...otherOld] = bodies.filter((body) => !isNew(body));
          expect(otherNew).toEqual([newBody]);
          expect(otherOld).toEqual([oldBody]);
          expect(oldBody?.system[0]?.text).toBe(oldSystem);
          expect({
            ...newBody,
            system: oldBody?.system,
            tools: newBody?.tools?.map((tool) =>
              tool.name === "delete_note"
                ? { ...tool, description: "Delete a note" }
                : tool
            ),
          }).toEqual(oldBody);
          expect(
            newBody?.tools?.find(({ name }) => name === "delete_note")
              ?.description
          ).toBe("Delete one note for good");
          expect(
            progress.runs
              .map(({ side, run, steps }) => `${side} ${run} ${steps[0]?.text}`)
              .toSorted()
          ).toEqual(["new 1 Warm", "new 2 Warm", "old 1 Short", "old 2 Short"]);
          expect(progress.costUsd).toBeCloseTo(4 * 0.00015, 8);
        }
      );
    },
    programLimitMillis
  );

  it(
    "shows a picked tool that changes something, and asks only the model",
    async () => {
      await withLab(
        () => ({ tool: "delete_note", input: { note: "milk" } }),
        async ({ call, requests, momentsFolder }) => {
          const { runs } = await tried(call, requestOf());

          expect(runs.map(({ outcome, steps }) => [outcome, steps])).toEqual(
            Array.from({ length: 2 }, () => [
              "answered",
              [
                {
                  text: "",
                  reasoning: "",
                  toolCalls: [
                    { name: "delete_note", input: '{"note":"milk"}' },
                  ],
                },
              ],
            ])
          );
          expect(requests.map(({ path }) => path)).toEqual([
            "/messages",
            "/messages",
          ]);
          expect(statSync(momentsFolder, { throwIfNoEntry: false })).toBe(
            undefined
          );
        }
      );
    },
    programLimitMillis
  );

  it(
    "gives a loaded definition of the Variant, and the model goes on",
    async () => {
      const variant = {
        ...noChange,
        changedTools: [toolOf("send_letter", "Post a paper letter", true)],
      };
      await withLab(
        ({ messages }) =>
          messages.length === 1
            ? { tool: "load_tools", input: { names: ["Schedules"] } }
            : { tool: "send_letter", input: { to: "Anna" } },
        async ({ call, requests }) => {
          const { runs } = await tried(call, requestOf({ variant }));

          expect(
            runs.map(({ steps }) =>
              steps.flatMap(({ toolCalls }) =>
                toolCalls.map(({ name }) => name)
              )
            )
          ).toEqual([
            ["load_tools", "send_letter"],
            ["load_tools", "send_letter"],
          ]);
          const goneOn = requests
            .map(({ body }) => body)
            .filter(({ messages }) => messages.length > 1);
          expect(
            goneOn.map((body) => JSON.stringify(body.messages.at(-1)))
          ).toEqual(
            Array.from({ length: 2 }, () =>
              expect.stringContaining(
                '{"type":"tool_reference","tool_name":"send_letter"}'
              )
            )
          );
          expect(
            goneOn
              .map(
                ({ tools }) =>
                  tools?.find(({ name }) => name === "send_letter")?.description
              )
              .toSorted()
          ).toEqual(["Post a paper letter", "Send a letter"]);
        }
      );
    },
    programLimitMillis
  );

  it("starts only a plan, one time, and the plan has the calls and the cost", async () => {
    await withLab(
      () => ({ text: "Hello" }),
      async ({ call, requests }) => {
        const unknown = await call("POST /api/try-start", {
          body: { id: "no-plan" },
        });
        const plan = await planOf(call, requestOf({ runsPerSide: 5 }));

        expect(unknown.status).toBe(404);
        expect(plan).toMatchObject({ runs: 10, highestModelCalls: 30 });
        expect(plan.highestCostUsd).toBeGreaterThan(30 * 16_000 * 0.5e-6);
        expect(plan.highestCostUsd).toBeLessThan(1);
        expect(requests).toEqual([]);

        const body = { id: plan.id };
        const first = await call("POST /api/try-start", { body });
        const second = await call("POST /api/try-start", { body });
        expect([first.status, second.status]).toEqual([200, 404]);
        await call("POST /api/try-stop", { body });
        await ended(call, plan.id);
      }
    );
  });

  it(
    "ends the calls that did not start after a stop",
    async () => {
      const firstCall = Promise.withResolvers<null>();
      const release = Promise.withResolvers<null>();
      await withLab(
        async () => {
          firstCall.resolve(null);
          await release.promise;
          return { tool: "load_tools", input: { names: ["send_letter"] } };
        },
        async ({ call, requests }) => {
          const { id } = await planOf(call, requestOf({ runsPerSide: 5 }));
          await call("POST /api/try-start", { body: { id } });
          await firstCall.promise;
          await call("POST /api/try-stop", { body: { id } });
          await vi.waitFor(() => expect(requests).toHaveLength(2));
          release.resolve(null);
          const progress = await ended(call, id);

          expect(progress.state).toBe("stopped");
          expect(requests).toHaveLength(2);
          expect(progress.runs).toHaveLength(2);
        }
      );
    },
    programLimitMillis
  );

  it(
    "calls no model when the stop comes before the first call",
    async () => {
      await withLab(
        () => ({ text: "An answer" }),
        async ({ call, requests }) => {
          const { id } = await planOf(call, requestOf({}));
          await call("POST /api/try-start", { body: { id } });
          await call("POST /api/try-stop", { body: { id } });
          const progress = await ended(call, id);

          expect(progress).toMatchObject({
            state: "stopped",
            problem: null,
            runs: [],
          });
          expect(requests).toHaveLength(0);
        }
      );
    },
    programLimitMillis
  );

  it(
    "shows a failed call as failed, calls the model one time, and gives no token",
    async () => {
      await withLab(
        ({ system }) =>
          system[0]?.text === "New"
            ? { failsWith: 429 }
            : { text: "An answer" },
        async ({ call, requests }) => {
          const { id } = await planOf(
            call,
            requestOf({ variant: { ...noChange, system: "New" } })
          );
          await call("POST /api/try-start", { body: { id } });
          const progress = await ended(call, id);
          const failed = progress.runs.find(({ side }) => side === "new");
          const { text } = await call("GET /api/try", { query: { id } });

          expect(failed).toMatchObject({
            outcome: "failed",
            error: "gateway error, HTTP 429, Too many requests",
            steps: [],
            costUsd: null,
          });
          expect(progress).toMatchObject({
            state: "finished",
            runsWithUnknownCost: 1,
          });
          expect(progress.costUsd).toBeCloseTo(0.00015, 8);
          expect(requests).toHaveLength(2);
          expect(new Set(requests.map(({ token }) => token))).toEqual(
            new Set([`Bearer ${gatewayToken}`])
          );
          expect(text).not.toContain(gatewayToken);
        }
      );
    },
    programLimitMillis
  );

  it("warns about each marked part, and gives the change as a diff", async () => {
    await withLab(
      () => ({ text: "" }),
      async ({ call }) => {
        const { moments } = await planOf(
          call,
          requestOf({
            moments: [
              {
                name: "Marked",
                kind: "reply",
                moment: {
                  ...chatMoment,
                  toolDefinitions: { content: null, marks: ["not_kept"] },
                },
              },
              { name: "Exact", kind: "reply", moment: chatMoment },
            ],
            variant: {
              ...noChange,
              system: oldSystem.replace("Be short.", "Be warm."),
              removedTools: ["delete_note"],
              reasoningEffort: "high",
            },
          })
        );

        expect(moments.map(({ inexactParts }) => inexactParts)).toEqual([
          [{ part: "tools", mark: "not_kept" }],
          [],
        ]);
        expect(moments[0]?.diff).toBe(
          [
            "--- reasoning effort",
            "+++ reasoning effort",
            "@@",
            "-medium",
            "+high",
            "--- system text",
            "+++ system text",
            "@@",
            " You are Billy.",
            "-Be short.",
            "+Be warm.",
            " Schedules:",
            " - send_letter: sends a letter",
          ].join("\n")
        );
        expect(moments[1]?.diff).toContain(
          "--- tool delete_note\n+++ tool delete_note\n@@\n-loads: at once"
        );
      }
    );
  });

  it("asks for the prices of a model that the checkout does not have", async () => {
    await withLab(
      () => ({ text: "" }),
      async ({ call }) => {
        const modelId = "anthropic/claude-made-up-1";
        const request = requestOf({ variant: { ...noChange, modelId } });
        const refused = await call<{ error: string }>("POST /api/try-plan", {
          body: request,
        });
        const plan = await planOf(call, {
          ...request,
          namedModels: [
            { id: modelId, inputUsdPerMillion: 1, outputUsdPerMillion: 5 },
          ],
        });

        expect(refused.status).toBe(400);
        expect(refused.value.error).toContain(modelId);
        expect(plan.moments[0]?.diff).toContain(`+${modelId}`);
      }
    );
  });
});

describe("a kept Moment of Billy Lab", () => {
  it("opens after a restart of the Lab, and git does not see it", async () => {
    await withLab(
      () => ({ text: "" }),
      async ({ call, reopened, momentsFolder }) => {
        const toKeep = {
          name: "A late evening",
          note: "Billy must ask before he writes to Anna.",
          kind: "reply",
          moment: chatMoment,
          variant: { ...noChange, system: "New" },
        };
        const {
          value: { id },
        } = await call<{ id: string }>("POST /api/keep-moment", {
          body: toKeep,
        });
        execFileSync("git", ["init", "--quiet"], { cwd: momentsFolder });
        const status = execFileSync("git", ["status", "--porcelain"], {
          cwd: momentsFolder,
          encoding: "utf-8",
        });
        const afterRestart = reopened();
        const opened = await afterRestart("GET /api/kept-moment", {
          query: { id },
        });
        const { mode } = statSync(nodePath.join(momentsFolder, `${id}.json`));

        expect(status).toBe("");
        expect(mode.toString(8).slice(-3)).toBe("600");
        expect(opened.value).toMatchObject(toKeep);

        const list = await afterRestart("GET /api/kept-moments");
        expect(list.value).toMatchObject({
          moments: [{ id, kept: { name: "A late evening" } }],
        });

        await afterRestart("POST /api/delete-moment", { body: { id } });
        const gone = await afterRestart("GET /api/kept-moment", {
          query: { id },
        });
        expect(gone.status).toBe(404);
      }
    );
  });

  it("reads and deletes no file outside its folder", async () => {
    await withLab(
      () => ({ text: "" }),
      async ({ call }) => {
        const id = "../../package";
        const read = await call("GET /api/kept-moment", { query: { id } });
        const removed = await call("POST /api/delete-moment", { body: { id } });

        expect([read.status, removed.status]).toEqual([404, 404]);
      }
    );
  });
});
