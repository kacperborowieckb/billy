import { Effect } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { readFileToolName } from "../file/file-tool-names.ts";
import { Files } from "../file/files.ts";
import { Conversation } from "../personal-agent/conversation.ts";
import { sideSessionToolsOf } from "../personal-agent/side-session-tools.ts";
import type { FinishedTurn } from "../personal-agent/stored-turn.ts";
import { sideSession } from "../personal-agent/turn-session.ts";
import type { SideSession } from "../personal-agent/turn-session.ts";
import type { WriteBackMarker } from "../personal-agent/write-back.ts";
import { runFacts } from "../run-tools/run-facts.ts";
import { firstLookFileName, listedNames } from "./first-look-text.ts";

interface FirstLookWriteBack {
  readonly eventId: string;
  readonly recordedAs?: string;
  readonly marker: WriteBackMarker;
  readonly text: string;
}

export const rememberCodeText = Effect.fnUntraced(function* rememberCodeText({
  eventId,
  recordedAs,
  marker: { localTime },
  text,
}: FirstLookWriteBack) {
  const conversation = yield* Conversation;
  yield* conversation.append({
    eventId,
    recordedAs,
    rows: [
      {
        kind: "write_back",
        message: {
          role: "assistant",
          content: `[First look, ${localTime}] ${text}`,
        },
        trustLevel: "owner",
        sourceConnections: [],
      },
    ],
  });
});

const reportStubOf = (names: readonly string[], fileId: string) =>
  `I sent the Owner a short report of what I read in ${listedNames(names)}. The report holds text of the service, so it is not here. When the Owner asks about it or answers it, first read it with ${readFileToolName} and the fileId ${fileId}.`;

export const firstLookSession = (
  behavior: BehaviorConfig,
  marker: WriteBackMarker,
  names: readonly string[]
): SideSession => ({
  ...sideSession({
    toolsFor: sideSessionToolsOf(behavior, runFacts.firstLook),
    marker,
    promptTrustLevel: "owner",
    quotedChat: "no_outside_text",
  }),
  commit: Effect.fnUntraced(function* commitFirstLook({
    eventId,
    ending,
  }: FinishedTurn) {
    if (ending._tag !== "Replied") {
      return;
    }
    const { fileId } = yield* (yield* Files).keepFirstLookText({
      sourceEventId: eventId,
      name: firstLookFileName(names),
      text: ending.text,
    });
    yield* rememberCodeText({
      eventId,
      marker,
      text: reportStubOf(names, fileId),
    });
  }),
  rememberFailureNotice: (eventId, text) =>
    rememberCodeText({
      eventId,
      recordedAs: `${eventId}:failure-notice`,
      marker,
      text,
    }),
});
