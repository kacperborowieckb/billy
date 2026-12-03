import { once } from "node:events";
import { createServer } from "node:http";

import { Effect, Schema } from "effect";

import { readBody, sendJson } from "./fake-http.ts";
import { waitUntilQuiet } from "./wait-until-quiet.ts";

const DataPointSchema = Schema.Struct({
  indexes: Schema.optionalKey(Schema.Array(Schema.String)),
  blobs: Schema.optionalKey(Schema.Array(Schema.Unknown)),
  doubles: Schema.optionalKey(Schema.Array(Schema.Number)),
});

export type WrittenDataPoint = typeof DataPointSchema.Type;

const decodePoint = Schema.decodeUnknownSync(DataPointSchema);

const quietMillis = 500;
const limitMillis = 5000;

export const startOperatorMetricSink = Effect.fnUntraced(
  function* startOperatorMetricSink() {
    const points: WrittenDataPoint[] = [];
    const server = createServer(async (request, response) => {
      try {
        points.push(decodePoint(await readBody(request)));
        sendJson(response, 200, { ok: true });
      } catch (error) {
        sendJson(response, 400, { ok: false, description: String(error) });
      }
    });
    const port = yield* Effect.acquireRelease(
      Effect.promise(async () => {
        server.listen(0, "127.0.0.1");
        await once(server, "listening");
        const address = server.address();
        if (typeof address !== "object" || address === null) {
          throw new Error("The Operator metric sink has no port");
        }
        return address.port;
      }),
      () =>
        Effect.promise(async () => {
          server.close();
          await once(server, "close");
        })
    );
    return {
      url: `http://127.0.0.1:${port}`,
      writtenPoints: Effect.fnUntraced(function* writtenPoints() {
        yield* waitUntilQuiet({
          count: () => points.length,
          quietMillis,
          limitMillis,
        });
        return [...points];
      }),
    };
  }
);

const fieldsOf = (prefix: string, values: readonly unknown[] | undefined) =>
  (values ?? []).map(
    (value, index) => `${prefix}${index + 1} ${String(value)}`
  );

export const renderDataPoint = (point: WrittenDataPoint, index: number) =>
  `Operator metric data point ${index + 1}: ${[
    ...fieldsOf("index", point.indexes),
    ...fieldsOf("blob", point.blobs),
    ...fieldsOf("double", point.doubles),
  ].join(", ")}`;

export const renderDataPoints = (points: readonly WrittenDataPoint[]) => [
  `Operator metric data points written by the local Worker: ${points.length}`,
  ...points.map(renderDataPoint),
];
