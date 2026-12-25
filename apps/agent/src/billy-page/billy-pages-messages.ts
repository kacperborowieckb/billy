import { allPagesListLimit, cardsWithoutAskLimit } from "./page-list-limits.ts";

export const pageNotReadyMessage =
  "The page could not be made or read. Tell the Owner that it did not work.";

export const keptSourceInMakeMessage =
  "The page is not stored. A source of the kind kept is only for op change. Declare each source of a new page.";

export const changeNeedsRequestMessage =
  "Nothing changed. op change needs request: all that the page must show after the change.";

export const prepareNeedsRequestMessage =
  "op prepare needs request: what the Owner wants to see on the page.";

export const prepareNext =
  "Now choose the sources, make the service reads that belong on the page, and then call op make with the layout.";

export const deletedNext =
  "The page left the list, and its earlier cards open nothing. Say it in one short sentence.";

export const setDeletedNext =
  "These pages left the list, and their earlier cards open nothing. pagesLeft is the number of pages that stay: when it is more than the Owner wants to keep, call op list and delete the rest now. Say it in one short sentence, with the number of deleted pages in digits and what stays. Do not list the deleted pages, and do not offer an undo.";

export const otherPagesInFacts = (others: number) =>
  `- ${others} more pages are there. When the subject can have a page that is not in this list, find it by words with op list before you make a new one.`;

export const moreFoundNext = (reached: number, total: number) =>
  `${total - reached} more pages have these words. When the Owner means them too, get them with the same words and offset ${reached}.`;

export const morePagesNext = (reached: number, total: number) =>
  `${total - reached} more pages are there. When you look for one page, find it by words. When the Owner asked for their pages in general, send only the pages of this list, and say in one short sentence how many more there are and that the Pages list in the app shows all of them. When they asked for all pages, or for a set such as all but one, get the rest first: op list with all true and offset ${reached}, which gives up to ${allPagesListLimit}, and more calls in the same step when that is not enough.`;

export const cardNotAskedForMessage = (others: number) =>
  `This card is not sent, because one reply brings at most ${cardsWithoutAskLimit} cards when the Owner did not ask for all of the pages or name this one. ${others} more pages are there: say in one short sentence that some pages come, how many more there are, and that the Pages list in the app shows all of them. Write nothing else: no names, no offer to send the others, and no word about this limit or about an earlier reply. Only when a word of the Owner's message means all or the rest, or names this page, call op send for it again with that word in askedWith.`;

export const noPageFoundNext = `No page has one of these words in its name. The name can say it in another way or in another language, so call op list with all true and no words, and look at the names before you say that there is no such page.`;

export const deleteNeedsPagesMessage =
  "Nothing is deleted. op delete needs pageIds: the id of each page that goes.";

export const unknownPagesOfDeleteMessage = (pageIds: readonly string[]) =>
  `Nothing is deleted, because no page has the id ${pageIds.map((pageId) => JSON.stringify(pageId)).join(", ")}. Call billy_pages with op list, and then delete all the pages in one new call with ids that it returns.`;

export const cardComesNext =
  "Code sends the card with the Open button after your reply. Say in one short sentence what the page shows, with no number, no link, and no word about the card itself.";

export const updateComesNext =
  "The page gets this result when the job finishes, and code sends its card. Now finish the job with one short sentence.";

export const fileComesNext =
  "Code sends the file after your reply. Say in one short sentence that the file comes, with no number and no link.";

export const pageMessageNeedsTextMessage =
  "The card or the file of a Billy Page waits, and code sends it only after a text reply. Answer the Owner with one short sentence that says what the page shows or that the file comes, with no number, no link, and no word about the card itself.";

export const incompleteCopyMessage =
  "No file is made. op copy needs pageId and form.";

export const jobUpdatesOnePageMessage =
  "This job updates one page, so it makes and changes no page. Give the new result with op update.";

export const noPageToUpdateMessage =
  "This job updates no page. Only the Update button on a page starts the job that gives it a new result. Make a new page, or send the card of the page with op send.";

export const noUpdateDataMessage =
  "op update needs data with the new result. The page keeps its old result.";
