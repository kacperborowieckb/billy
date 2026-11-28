import { Effect } from "effect";

import type { OwnerId } from "../owner-id.ts";
import type { FailedTurnKind, FailureKind } from "./storage-values.ts";

export interface FailedTurnLogLine {
  readonly ownerId: OwnerId;
  readonly eventId: string;
  readonly turnKind: FailedTurnKind;
  readonly kind: FailureKind;
  readonly httpStatus?: number;
  readonly modelId?: string;
}

export const logFailedTurn = ({ kind, ...line }: FailedTurnLogLine) =>
  Effect.logError("Failed Turn").pipe(
    Effect.annotateLogs({ ...line, failureKind: kind })
  );
