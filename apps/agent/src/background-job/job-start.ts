import { Option } from "effect";

import { holdsUntrustedFileText } from "../file/file-text.ts";
import type { Burst } from "../personal-agent/burst.ts";
import { trustLevelOfBurst } from "../personal-agent/burst.ts";
import { eventMessage } from "../personal-agent/event-message.ts";
import type { OwnerMessageEvent } from "../personal-agent/inbox.ts";
import type { JobStartContext } from "./job-start-context.ts";
import type { JobTrust } from "./job-trust.ts";

export interface JobStartOfBurst {
  readonly context: JobStartContext;
  readonly trust: JobTrust;
}

const isForward = ({ forwardOrigin }: OwnerMessageEvent) =>
  forwardOrigin !== undefined;

const forwardTextOf = (event: OwnerMessageEvent) => {
  const { content } = eventMessage(event);
  return typeof content === "string" ? content : "";
};

export const ownWordsOf = (burst: Burst): Option.Option<string> => {
  const ownWords = burst
    .filter((event) => !isForward(event))
    .map(({ text }) => text.trim())
    .filter((text) => text !== "");
  return ownWords.length === 0
    ? Option.none()
    : Option.some(ownWords.join("\n"));
};

export const jobStartOf = (
  burst: Burst,
  earlierOwnerMessages: readonly string[]
): Option.Option<JobStartOfBurst> => {
  const goal = ownWordsOf(burst);
  if (Option.isNone(goal)) {
    return Option.none();
  }
  const forwards = burst.filter(isForward).map(forwardTextOf);
  return Option.some({
    context: {
      goal: goal.value,
      earlierOwnerMessages,
      forwards,
      fileIds: burst.flatMap(({ file }) =>
        file === undefined ? [] : [file.fileId]
      ),
    },
    trust: {
      trustLevel: trustLevelOfBurst(burst),
      sourceConnections: [],
      ownAccountsRead: [],
      gotUntrustedFileText: holdsUntrustedFileText(forwards),
      mayHoldPrivateText: false,
    },
  });
};
