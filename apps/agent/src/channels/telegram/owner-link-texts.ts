import { removalPeriodDays } from "../../directory/removal-period.ts";

export const letsGoLabel = "Let's go";

const whatBillyDoes =
  "i remember things for you, chase what you forget, and do small jobs in your calendar and mail";

export const inviteWelcomeText = (inviterName: string) =>
  `hey, i'm billy. ${inviterName} invited you. ${whatBillyDoes}`;

export const claimWelcomeText = `hey, i'm billy. ${whatBillyDoes}`;

export const linkRefusedText = "this link doesn't work, ask for a new one";

export const alreadyOwnerText = "you're already in, just text me";

export const accessEndedText = (inviterName: string) =>
  `${inviterName} ended your access, your data is deleted in ${removalPeriodDays} days`;
