import { Option } from "effect";

import { holdsUntrustedFileText } from "../file/file-text.ts";
import type { Burst } from "../personal-agent/burst.ts";
import { trustLevelOfBurst } from "../personal-agent/burst.ts";
import { eventMessage } from "../personal-agent/event-message.ts";
import type { OwnerMessageEvent } from "../personal-agent/inbox.ts";
import type { JobTrust } from "./background-jobs.ts";
import type { JobStartContext } from "./job-start-context.ts";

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

export const jobStartOf = (burst: Burst): Option.Option<JobStartOfBurst> => {
  const ownWords = burst
    .filter((event) => !isForward(event))
    .map(({ text }) => text.trim())
    .filter((text) => text !== "");
  if (ownWords.length === 0) {
    return Option.none();
  }
  const forwards = burst.filter(isForward).map(forwardTextOf);
  return Option.some({
    context: {
      goal: ownWords.join("\n"),
      forwards,
      fileIds: burst.flatMap(({ file }) =>
        file === undefined ? [] : [file.fileId]
      ),
    },
    trust: {
      trustLevel: trustLevelOfBurst(burst),
      sourceConnections: [],
      gotUntrustedFileText: holdsUntrustedFileText(forwards),
    },
  });
};
