import { Effect, Schema } from "effect";

export const bodyOf = <Body>(
  request: Request,
  schema: Schema.Codec<Body, unknown>
) =>
  Effect.tryPromise(() => request.json()).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(schema)),
    Effect.option
  );
