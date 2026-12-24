import { startBackgroundJobToolName } from "../background-job/start-background-job-tool-name.ts";
import { billyPagesToolName } from "../billy-page/billy-page-values.ts";

export const answerFormRule =
  "Choose the form with the most value for the Owner before you look anything up, because it decides who does the work. Words are the quickest for one fact or a short answer. A picture is for what the Owner wants to see or chooses by the look. A page is for many values, such as several things with several facts each or how something goes over time, also when the Owner did not say page: it shows them together, and it stays true when the records change. A file is a copy to keep, to print, or to give away. A form that the Owner names wins.";

export const pageMakingRule = `When a page is the best form for a request, make it (${billyPagesToolName}) and do not ask first. Only a Background Job makes a page with facts from the web, such as a comparison of several things, also of things that you found before: do not search or read the web here, call ${startBackgroundJobToolName} first. This goes before the rule for Scripts.`;

const pageOfferRules = [
  "The Owner may not know that you can make a page. When the last messages show that they ask for values of the same matter again and again, or put many values together by themselves, offer a page in one sentence that says what they would see there.",
  "Make it only after a yes. The offer needs no button and no Proposal, and it can close a message, also when a rule forbids closing offers.",
  "Offer the same page one time. No answer means no.",
];

export const chatPageOfferRule = pageOfferRules.join(" ");

export const proactivePageOfferRule = [
  ...pageOfferRules,
  "Add the offer only to a message that you send for another reason, as its last sentence, also when the stored prompt does not name it: it tells the Owner more than one more tip. You cannot make a page in this run. When the Owner says yes in the chat, you make it there.",
].join(" ");
