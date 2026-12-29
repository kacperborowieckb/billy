import { request as httpRequest } from "node:http";

import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { startLocalServer } from "../local-server.ts";
import { labListener } from "./lab-server.ts";
import { runsRoutes } from "./runs-routes.ts";

const operatorToken = "made-up-operator-token";

interface Asked {
  readonly path: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly method?: string;
}

const ownPage = { "x-billy-lab": "1" };

const ask = (port: number, { path, headers = {}, method = "GET" }: Asked) => {
  const { promise, resolve, reject } = Promise.withResolvers<{
    status: number;
    text: string;
  }>();
  httpRequest(
    { host: "127.0.0.1", port, path, method, headers },
    async (response) => {
      const chunks = await response.toArray();
      resolve({
        status: response.statusCode ?? 0,
        text: `${JSON.stringify(response.headers)}${Buffer.concat(chunks).toString()}`,
      });
    }
  )
    .on("error", reject)
    .end();
  return promise;
};

const withLab = <Value>(use: (port: number) => Promise<Value>) =>
  Effect.runPromise(
    Effect.gen(function* withLabEffect() {
      const seenTokens: (string | undefined)[] = [];
      const workerPort = yield* startLocalServer((request, response) => {
        seenTokens.push(request.headers.authorization);
        response.writeHead(200, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ asked: request.url }));
      });
      const labPort = yield* startLocalServer(
        labListener(
          {
            workerUrl: `http://127.0.0.1:${workerPort}`,
            token: operatorToken,
            ownerId: "owner-1",
          },
          runsRoutes
        )
      );
      const value = yield* Effect.promise(() => use(labPort));
      return { value, seenTokens };
    }).pipe(Effect.scoped)
  );

const statusFor = async (asked: Asked) => {
  const { value, seenTokens } = await withLab((port) => ask(port, asked));
  return { status: value.status, workerWasAsked: seenTokens.length > 0 };
};

describe("the server of Billy Lab", () => {
  it("reads the runs of its Owner for its own page", async () => {
    const { value, seenTokens } = await withLab((port) =>
      ask(port, { path: "/api/runs", headers: ownPage })
    );

    expect(value.status).toBe(200);
    expect(value.text).toContain("/operator/lab/runs?ownerId=owner-1");
    expect(seenTokens).toEqual([`Bearer ${operatorToken}`]);
  });

  it.each([
    ["a foreign origin", { ...ownPage, origin: "https://other.example" }],
    ["a foreign host name", { ...ownPage, host: "other.example:8790" }],
    ["another website", { ...ownPage, "sec-fetch-site": "cross-site" }],
    ["another local port", { ...ownPage, "sec-fetch-site": "same-site" }],
    ["no header of the page", {}],
  ])("refuses content for %s and asks no Worker", async (_, headers) => {
    expect(await statusFor({ path: "/api/runs", headers })).toEqual({
      status: 403,
      workerWasAsked: false,
    });
  });

  it("refuses the page itself for a foreign host name", async () => {
    expect(
      await statusFor({ path: "/", headers: { host: "other.example" } })
    ).toEqual({ status: 403, workerWasAsked: false });
  });

  it("serves no file outside the page, and changes nothing", async () => {
    expect(await statusFor({ path: "//" })).toMatchObject({ status: 404 });
    expect(await statusFor({ path: "/page/../lab-server.ts" })).toMatchObject({
      status: 404,
    });
    expect(
      await statusFor({ path: "/api/runs", method: "POST", headers: ownPage })
    ).toEqual({ status: 404, workerWasAsked: false });
  });

  it("gives the page no token, and loads nothing from outside", async () => {
    const { value } = await withLab(async (port) => {
      const pages = ["/", "/page/main.ts", "/page/runs-view.ts"];
      const answers = await Promise.all([
        ...pages.map((path) => ask(port, { path })),
        ask(port, { path: "/api/runs", headers: ownPage }),
        ask(port, { path: "/api/run?run=trace-1", headers: ownPage }),
      ]);
      return answers;
    });

    expect(value.map(({ status }) => status)).toEqual([
      200, 200, 200, 200, 200,
    ]);
    const text = value.map((answer) => answer.text).join("\n");
    expect(text).not.toContain(operatorToken);
    expect(text).toContain("default-src 'none'");
    expect(text).not.toContain("import type");
  });

  it("serves each module that a module of the page imports", async () => {
    const missing = await withLab(async (port) => {
      const isServed = new Map<string, boolean>();
      const visit = async (path: string): Promise<void> => {
        if (isServed.has(path)) {
          return;
        }
        isServed.set(path, false);
        const { status, text } = await ask(port, { path });
        isServed.set(path, status === 200);
        const imported = [...text.matchAll(/from "(?<name>[^"]+)"/gu)].map(
          ({ groups }) =>
            new URL(groups?.["name"] ?? "", `http://lab${path}`).pathname
        );
        await Promise.all(imported.map(visit));
      };
      await visit("/page/main.ts");
      return [...isServed].filter(([, served]) => !served);
    });

    expect(missing.value).toEqual([]);
  });

  it("says that the Worker did not answer, with no token", async () => {
    const answer = await Effect.runPromise(
      Effect.gen(function* noWorkerEffect() {
        const port = yield* startLocalServer(
          labListener(
            {
              workerUrl: "http://127.0.0.1:1",
              token: operatorToken,
              ownerId: "owner-1",
            },
            runsRoutes
          )
        );
        return yield* Effect.promise(() =>
          ask(port, { path: "/api/runs", headers: ownPage })
        );
      }).pipe(Effect.scoped)
    );

    expect(answer.status).toBe(502);
    expect(answer.text).not.toContain(operatorToken);
  });
});
