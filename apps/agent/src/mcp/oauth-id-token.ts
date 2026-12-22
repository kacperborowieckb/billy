import { Option, Schema } from "effect";

const decodeEmailClaim = Schema.decodeUnknownOption(
  Schema.StringFromBase64Url.pipe(
    Schema.decodeTo(
      Schema.fromJsonString(Schema.Struct({ email: Schema.NonEmptyString }))
    )
  )
);

export const emailOfIdToken = (idToken: string | undefined) =>
  decodeEmailClaim(idToken?.split(".")[1]).pipe(
    Option.map(({ email }) => email),
    Option.getOrUndefined
  );
