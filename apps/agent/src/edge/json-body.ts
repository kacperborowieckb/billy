import { Effect, Schema } from "effect";
import type { SchemaAST } from "effect";

export const bodyOf = <Body>(
  request: Request,
  schema: Schema.Codec<Body, unknown>,
  options?: SchemaAST.ParseOptions
) =>
  Effect.tryPromise(() => request.json()).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(schema, options)),
    Effect.option
  );
