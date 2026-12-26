import { removalPeriodDays } from "../../directory/removal-period.ts";

export const letsGoLabel = "Let's go";

export const inviteWelcomeText = (inviterName: string) =>
  `hey, i'm billy. ${inviterName} invited you`;

export const claimWelcomeText = "hey, i'm billy";

export const linkRefusedText = "this link doesn't work, ask for a new one";

export const alreadyOwnerText = "you're already in, just text me";

export const accessEndedText = (inviterName: string) =>
  `${inviterName} ended your access, your data is deleted in ${removalPeriodDays} days`;
