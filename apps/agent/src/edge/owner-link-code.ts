import { DateTime, Duration, Effect } from "effect";

import { base64UrlOf } from "../base64-url.ts";

const lifetimeDays = 7;

const codeBytes = 32;

export const newOwnerLinkCode = Effect.sync(() =>
  base64UrlOf(crypto.getRandomValues(new Uint8Array(codeBytes)))
);

export const ownerLinkExpiryAfter = (madeAt: DateTime.Utc) =>
  DateTime.formatIso(DateTime.addDuration(madeAt, Duration.days(lifetimeDays)));
