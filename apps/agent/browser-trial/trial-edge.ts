import { Effect, Schema } from "effect";
import type { Layer } from "effect";

import { BrowserEngineInvalid } from "../src/browser/browser-engine-name.ts";
import type { BrowserEngine } from "../src/browser/browser-engine.ts";
import { ExcludedSitesInvalid } from "../src/browser/excluded-sites.ts";
import { bearerToken, matchesSecret } from "../src/edge/secret.ts";
import {
  bookingChecks,
  checksOfSwitches,
  runBookingChecks,
} from "./booking-site/booking-checks.ts";
import type { BookingDesk } from "./booking-site/booking-desk.ts";
import { runSenderChecks } from "./booking-site/sender-checks.ts";
import { ways } from "./booking-site/senders.ts";
import { runEngineContract } from "./engine-contract.ts";
import {
  isTestSiteRequest,
  testSiteResponse,
} from "./test-site/render-site-page.ts";
import {
  BookingLineSchema,
  BookingRequestSchema,
  bookingRoute,
  contractRoute,
  ContractLineSchema,
  LookAnswerSchema,
  LookRequestSchema,
  lookRoute,
  sendersRoute,
  SendersRequestSchema,
  SiteLineSchema,
  SiteListRequestSchema,
  siteListRoute,
} from "./trial-contract.ts";
import { lookAt, visitSite } from "./visit-site.ts";

type Engine = Layer.Layer<BrowserEngine>;

type Report<Line> = (line: Line) => Effect.Effect<void>;

const lineStreamOf = <Line>(
  encode: (line: Line) => unknown,
  work: (report: Report<Line>) => Effect.Effect<unknown>,
  context: ExecutionContext
) => {
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const writer = writable.getWriter();
  const encoder = new TextEncoder();
  context.waitUntil(
    Effect.runPromise(
      work((line) =>
        Effect.promise(() =>
          writer.write(encoder.encode(`${JSON.stringify(encode(line))}\n`))
        )
      ).pipe(Effect.ensuring(Effect.promise(() => writer.close())))
    )
  );
  return new Response(readable, {
    headers: { "content-type": "application/x-ndjson" },
  });
};

const answerLook = async (request: Request, engine: Engine) => {
  const { url, screenshot } = Schema.decodeUnknownSync(LookRequestSchema)(
    await request.json()
  );
  return Effect.runPromise(
    lookAt(url, screenshot).pipe(
      Effect.provide(engine),
      Effect.match({
        onSuccess: (answer) =>
          Response.json(Schema.encodeSync(LookAnswerSchema)(answer)),
        onFailure: ({ message }) => new Response(message, { status: 502 }),
      })
    )
  );
};

const answerContract = (
  request: Request,
  engine: Engine,
  context: ExecutionContext
) =>
  lineStreamOf(
    Schema.encodeSync(ContractLineSchema),
    (report) =>
      runEngineContract(new URL(request.url).origin, report).pipe(
        Effect.provide(engine)
      ),
    context
  );

const answerSiteList = async (
  request: Request,
  engine: Engine,
  context: ExecutionContext
) => {
  const { sites } = Schema.decodeUnknownSync(SiteListRequestSchema)(
    await request.json()
  );
  return lineStreamOf(
    Schema.encodeSync(SiteLineSchema),
    (report) =>
      Effect.forEach(sites, (url) =>
        Effect.flatMap(visitSite(url), report)
      ).pipe(Effect.provide(engine)),
    context
  );
};

interface DeskWork {
  readonly engine: Engine;
  readonly desk: BookingDesk | undefined;
  readonly context: ExecutionContext;
}

const answerBooking = async (
  request: Request,
  { engine, desk, context }: DeskWork
) => {
  if (desk === undefined) {
    return new Response("This Worker has no booking site", { status: 404 });
  }
  const { switches } = Schema.decodeUnknownSync(BookingRequestSchema)(
    await request.json()
  );
  return lineStreamOf(
    Schema.encodeSync(BookingLineSchema),
    (report) =>
      runBookingChecks(
        desk,
        switches.length === 0 ? bookingChecks : checksOfSwitches(switches),
        report
      ).pipe(Effect.provide(engine)),
    context
  );
};

const answerSenders = async (
  request: Request,
  { engine, desk, context }: DeskWork
) => {
  if (desk === undefined) {
    return new Response("This Worker has no booking site", { status: 404 });
  }
  const { ways: asked } = Schema.decodeUnknownSync(SendersRequestSchema)(
    await request.json()
  );
  return lineStreamOf(
    Schema.encodeSync(BookingLineSchema),
    (report) =>
      runSenderChecks(desk, asked.length === 0 ? ways : asked, report).pipe(
        Effect.provide(engine)
      ),
    context
  );
};

const engineOrRefusal = (engineOf: () => Engine) => {
  try {
    return engineOf();
  } catch (error) {
    if (
      error instanceof BrowserEngineInvalid ||
      error instanceof ExcludedSitesInvalid
    ) {
      return new Response(error.message, { status: 500 });
    }
    throw error;
  }
};

export const trialEdge = <TrialEnv extends { readonly TRIAL_KEY: string }>(
  engineOf: (env: TrialEnv) => Engine,
  deskOf?: (env: TrialEnv) => BookingDesk
): ExportedHandler<TrialEnv> => ({
  fetch: (request, env, context) => {
    if (isTestSiteRequest(request)) {
      return testSiteResponse(request);
    }
    if (!matchesSecret(bearerToken(request), env.TRIAL_KEY)) {
      return new Response("Unauthorized", { status: 401 });
    }
    const engine = engineOrRefusal(() => engineOf(env));
    if (engine instanceof Response) {
      return engine;
    }
    switch (`${request.method} ${new URL(request.url).pathname}`) {
      case `POST ${lookRoute}`: {
        return answerLook(request, engine);
      }
      case `POST ${contractRoute}`: {
        return answerContract(request, engine, context);
      }
      case `POST ${siteListRoute}`: {
        return answerSiteList(request, engine, context);
      }
      case `POST ${bookingRoute}`: {
        return answerBooking(request, {
          engine,
          desk: deskOf?.(env),
          context,
        });
      }
      case `POST ${sendersRoute}`: {
        return answerSenders(request, {
          engine,
          desk: deskOf?.(env),
          context,
        });
      }
      default: {
        return new Response("Not found", { status: 404 });
      }
    }
  },
});
