import { Option } from "effect";

import { holdsUntrustedFileText } from "../file/file-text.ts";
import type { Burst } from "../personal-agent/burst.ts";
import { trustLevelOfBurst } from "../personal-agent/burst.ts";
import { eventMessage } from "../personal-agent/event-message.ts";
import type { OwnerMessageEvent } from "../personal-agent/inbox.ts";
import type { OwnWords } from "../personal-agent/own-words.ts";
import type { EarlierResult, JobStartContext } from "./job-start-context.ts";
import type { JobTrust } from "./job-trust.ts";

export interface JobStartParts {
  readonly data: Omit<JobStartContext, "goal">;
  readonly trust: JobTrust;
  readonly recordIds: readonly string[];
}

const isForward = ({ forwardOrigin }: OwnerMessageEvent) =>
  forwardOrigin !== undefined;

const forwardTextOf = (event: OwnerMessageEvent) => {
  const { content } = eventMessage(event);
  return typeof content === "string" ? content : "";
};

export const ownMessagesOf = (burst: Burst) =>
  burst
    .filter((event) => !isForward(event))
    .map(({ eventId, text }) => ({ eventId, text: text.trim() }))
    .filter(({ text }) => text !== "");

export const ownWordsOf = (burst: Burst): Option.Option<string> => {
  const ownWords = ownMessagesOf(burst).map(({ text }) => text);
  return ownWords.length === 0
    ? Option.none()
    : Option.some(ownWords.join("\n"));
};

export const startPartsOfBurst = (
  burst: Burst,
  earlierOwnerMessages: readonly Pick<OwnWords, "eventId" | "text">[],
  earlierResults: readonly EarlierResult[]
): JobStartParts => {
  const forwards = burst.filter(isForward).map(forwardTextOf);
  const fileIds = burst.flatMap(({ file }) =>
    file === undefined ? [] : [file.fileId]
  );
  return {
    data: {
      earlierOwnerMessages: earlierOwnerMessages.map(({ text }) => text),
      messageEventIds: [...earlierOwnerMessages, ...burst].map(
        ({ eventId }) => eventId
      ),
      earlierResults,
      forwards,
      fileIds,
    },
    trust: {
      trustLevel: trustLevelOfBurst(burst),
      sourceConnections: [],
      ownAccountsRead: [],
      gotUntrustedFileText: holdsUntrustedFileText(forwards),
      mayHoldPrivateText: false,
      knowsPrivateText: forwards.length > 0 || fileIds.length > 0,
    },
    recordIds: fileIds,
  };
};
