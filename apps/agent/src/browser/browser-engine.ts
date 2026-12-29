import { Context } from "effect";
import type { Effect, Scope } from "effect";

import type { BrowserFailed, BrowserFailureReason } from "./browser-failed.ts";
import type { BrowserLook, PagePicture } from "./browser-look.ts";
import type { BrowserStep } from "./browser-step.ts";
import type { ExcludedSites } from "./excluded-sites.ts";
import type { SendClick, SendReport, ValueHold } from "./send-click.ts";

export interface BrowserVisitor {
  readonly locale: string;
  readonly timeZone: string;
}

export interface LookOptions {
  readonly screenshot: boolean;
}

export interface WatchedPicture {
  readonly pictureId: string;
  readonly url: string;
  readonly takenAtMillis: number;
  readonly jpeg?: Uint8Array;
}

export interface NextPicture {
  readonly seenPictureId?: string | undefined;
  readonly waitMillis: number;
}

export interface BrowserSession {
  readonly look: (
    options: LookOptions
  ) => Effect.Effect<BrowserLook, BrowserFailed>;
  readonly picture: Effect.Effect<PagePicture, BrowserFailed>;
  readonly nextPicture: (
    next: NextPicture
  ) => Effect.Effect<WatchedPicture | null, BrowserFailed>;
  readonly run: (step: BrowserStep) => Effect.Effect<void, BrowserFailed>;
  readonly holdValues: (hold: ValueHold) => Effect.Effect<void, BrowserFailed>;
  readonly send: (click: SendClick) => Effect.Effect<SendReport, BrowserFailed>;
}

export type RecordMachineTime = (millis: number) => Effect.Effect<void>;

export interface BrowserEngineFacts {
  readonly name: string;
  readonly hourCostUsd: number;
  readonly signsRequests: boolean;
  readonly canStopSending: boolean;
  readonly failureReasons: readonly BrowserFailureReason[];
}

export class BrowserEngine extends Context.Service<
  BrowserEngine,
  {
    readonly facts: BrowserEngineFacts;
    readonly excludedSites: ExcludedSites;
    readonly maySendForms: boolean;
    readonly open: (
      visitor: BrowserVisitor,
      recordMachineTime: RecordMachineTime
    ) => Effect.Effect<BrowserSession, BrowserFailed, Scope.Scope>;
  }
>()("BrowserEngine") {}

const millisPerHour = 3_600_000;

export const machineCostUsdOf = (
  { hourCostUsd }: Pick<BrowserEngineFacts, "hourCostUsd">,
  machineMillis: number
) => (machineMillis / millisPerHour) * hourCostUsd;
