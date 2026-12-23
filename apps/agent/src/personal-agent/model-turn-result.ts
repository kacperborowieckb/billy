import type { TurnFailure } from "./turn-failure.ts";

export type ModelTurnResult =
  | { readonly _tag: "Sent" }
  | { readonly _tag: "Silent" }
  | { readonly _tag: "Failed"; readonly failure: TurnFailure }
  | { readonly _tag: "SendFailed"; readonly failure: TurnFailure }
  | { readonly _tag: "Superseded" }
  | { readonly _tag: "Held" };

export const sent: ModelTurnResult = { _tag: "Sent" };
export const silentResult: ModelTurnResult = { _tag: "Silent" };
export const superseded: ModelTurnResult = { _tag: "Superseded" };
export const heldResult: ModelTurnResult = { _tag: "Held" };
