import { removalPeriodDays } from "../../directory/removal-period.ts";

export const letsGoLabel = "Let's go";

const whatBillyDoes =
  "a goal, a chore, a thing you've been putting off for weeks, just say it and i'll take it from there\n\ni'll text you first when it matters, and ask before anything i can't undo";

export const inviteWelcomeText = (inviterName: string) =>
  `hey, i'm billy. ${inviterName} invited you. ${whatBillyDoes}`;

export const claimWelcomeText = `hey, i'm billy. ${whatBillyDoes}`;

export const linkRefusedText = "this link doesn't work, ask for a new one";

export const alreadyOwnerText = "you're already in, just text me";

export const accessEndedText = (inviterName: string) =>
  `${inviterName} ended your access, your data is deleted in ${removalPeriodDays} days`;
