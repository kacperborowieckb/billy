import { isOwnAccount } from "../approval/own-accounts.ts";
import type { JobWakeData } from "../background-job/job-start-context.ts";
import type { JobTrust } from "../background-job/job-trust.ts";
import { markUntrustedFileText } from "../file/file-text.ts";
import { markUntrustedContent } from "../notes/note.ts";
import { sourceConnectionOfRead } from "./trigger-card.ts";
import { isPageWatchRead } from "./trigger-read.ts";
import { matchValuesText } from "./trigger-text.ts";
import type { StoredFire, StoredTrigger } from "./triggers.ts";

const ownRecordsSource = "the records of the Owner";

const markedForFire = (
  text: string,
  { trustLevel, readUntrustedFileText }: StoredFire
) => {
  if (readUntrustedFileText) {
    return markUntrustedFileText(text);
  }
  return trustLevel === "untrusted" ? markUntrustedContent(text) : text;
};

export const matchTextOf = (
  { label }: Pick<StoredTrigger, "label">,
  fire: StoredFire
) =>
  markedForFire(
    `Watch: ${label}\nMatch: ${matchValuesText(fire.matchValues)}`,
    fire
  );

const sourcesOf = ({ read }: StoredTrigger) =>
  read === undefined ? [] : [sourceConnectionOfRead(read)];

export const wakeDataOfFire = (
  trigger: StoredTrigger,
  fire: StoredFire
): JobWakeData => ({
  source: sourcesOf(trigger)[0] ?? ownRecordsSource,
  trustLevel: fire.trustLevel,
  text: matchTextOf(trigger, fire),
});

export const trustOfFire = (
  trigger: StoredTrigger,
  fire: StoredFire
): JobTrust => {
  const sources = sourcesOf(trigger);
  const isPublicPage =
    trigger.read !== undefined && isPageWatchRead(trigger.read);
  return {
    trustLevel: fire.trustLevel,
    sourceConnections: sources,
    ownAccountsRead: sources.filter(isOwnAccount),
    gotUntrustedFileText: fire.readUntrustedFileText,
    mayHoldPrivateText: fire.trustLevel === "untrusted" && !isPublicPage,
    knowsPrivateText: !isPublicPage,
  };
};
