import { startBackgroundJobToolName } from "../background-job/start-background-job-tool-name.ts";
import { billyPagesToolName } from "../billy-page/billy-page-values.ts";

export const answerFormRule =
  "Choose the form that gives the Owner the most value for what they want to know or do, and choose it before you look anything up, because it decides who does the work. Words are the quickest to read for one fact or a short answer, so they are the usual form. A picture says more when the Owner wants to see something or chooses by the look. A page helps when words would make the Owner hold many values in their head, such as several things with several facts each, also when the Owner did not say page: it shows them together, in the shape that the question has, so a person sees how something goes and does not have to read it out of sentences, and it stays true when the records change. A file is a copy to keep, to print, or to give to another person. When the Owner names a form, use that form.";

export const pageMakingRule = `Pages and their files come from ${billyPagesToolName}. When the Owner asks for something and a page is its best form, make the page and do not ask first. A page with facts from the web can come only from a Background Job. So when the page needs them, also about things that you found in an earlier answer, do not search or read the web here: call ${startBackgroundJobToolName} first, and the job reads them and makes the page. Several things of the web to compare on several facts are such a page, and here this rule goes before the rule for Scripts.`;

const pageOfferRules = [
  "The Owner may not know that you can make a page. Read the last messages of the chat for this: when the Owner asked for values of the same matter again and again, or has to put many values together by themselves, offer a page in one sentence that says what they would see there.",
  "Make it only after they say yes, because a page that nobody wanted is one more thing to look at.",
  "A page changes no record, so the offer needs no button and no Proposal: the Owner answers in words. This offer can close a message, also when a rule forbids closing offers.",
  "Offer the same page one time. No answer means no.",
];

export const chatPageOfferRule = pageOfferRules.join(" ");

export const proactivePageOfferRule = [
  ...pageOfferRules,
  "Add the offer only to a message that you send for another reason, as its last sentence, also when the stored prompt does not name it: it tells the Owner more than one more tip. You cannot make a page in this run. When the Owner says yes in the chat, you make it there.",
].join(" ");
