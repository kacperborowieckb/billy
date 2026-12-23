import type { TurnPreparation } from "./turn-preparation.ts";
import type { SessionRequest } from "./turn-session.ts";

export const startMayHoldPrivateText = (
  preparation: Pick<TurnPreparation, "mayHoldPrivateText">,
  {
    historyOwnTrustLevel,
    carriedHistory,
  }: Pick<SessionRequest, "carriedHistory" | "historyOwnTrustLevel">
) =>
  preparation.mayHoldPrivateText !== false ||
  historyOwnTrustLevel === "untrusted" ||
  carriedHistory.length > 0;
