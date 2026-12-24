import { billyPagesToolName } from "../billy-page/billy-page-values.ts";

export const answerFormRule =
  "Choose the form that gives the Owner the most value for what they want to know or do. Words are the quickest to read for one fact or a short answer, so they are the usual form. A picture says more when the Owner wants to see something or chooses by the look. A page helps when words would make the Owner hold many values in their head: it shows them together, in the shape that the question has, and it stays true when the records change. A file is a copy to keep, to print, or to give to another person. When the Owner names a form, use that form.";

export const pageMakingRule = `Pages and their files come from ${billyPagesToolName}. When the Owner asks for something and a page is its best form, make the page and do not ask first.`;

const pageOfferRules = [
  "The Owner may not know that you can make a page. When they did not ask for something, and you see that they come back to the same matter or have to put many values together by themselves, offer a page in one sentence that says what they would see there.",
  "Make it only after they say yes, because a page that nobody wanted is one more thing to look at.",
  "A page changes no record, so the offer needs no button and no Proposal: the Owner answers in words. This offer can close a message, also when a rule forbids closing offers.",
  "Offer the same page one time. No answer means no.",
];

export const chatPageOfferRule = pageOfferRules.join(" ");

export const proactivePageOfferRule = [
  ...pageOfferRules,
  "Add the offer only to a message that you send for another reason. You cannot make a page in this run. When the Owner says yes in the chat, you make it there.",
].join(" ");
