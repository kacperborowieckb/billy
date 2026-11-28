import { DateTime } from "effect";

import { pendingOAuthOf } from "./oauth-start.ts";
import {
  expiryOf,
  pendingOAuthKeyPrefix,
  settledOAuthKeyPrefix,
  settledOAuthOf,
  usedProofKeyPrefix,
} from "./oauth-storage-keys.ts";

export const forgetExpiredOAuthRecords = async (
  storage: DurableObjectStorage
) => {
  const now = DateTime.toEpochMillis(DateTime.nowUnsafe());
  const isExpired = (expiresAtMillis: number | undefined) =>
    expiresAtMillis === undefined || expiresAtMillis <= now;
  const expiredKeysOf = async (
    prefix: string,
    readExpiry: (stored: unknown) => number | undefined
  ) => {
    const stored = await storage.list({ prefix });
    return [...stored]
      .filter(([, value]) => isExpired(readExpiry(value)))
      .map(([key]) => key);
  };
  const expired = [
    ...(await expiredKeysOf(
      pendingOAuthKeyPrefix,
      (stored) => pendingOAuthOf(stored)?.expiresAtMillis
    )),
    ...(await expiredKeysOf(usedProofKeyPrefix, expiryOf)),
    ...(await expiredKeysOf(
      settledOAuthKeyPrefix,
      (stored) => settledOAuthOf(stored)?.expiresAtMillis
    )),
  ];
  if (expired.length > 0) {
    await storage.delete(expired);
  }
};
