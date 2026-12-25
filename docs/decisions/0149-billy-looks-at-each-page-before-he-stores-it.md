# 0149: Billy looks at each page before he stores it

Status: accepted

Date: 2026-12-24

Issue [#1166](https://github.com/kacperborowieckb/billy/issues/1166), part 3 of spec [#1160](https://github.com/kacperborowieckb/billy/issues/1160). The repository owner decided on 2026-12-24 that Billy sees a picture of each new page and each new version, repairs what is broken, unreadable, or generic, and sends no page that is still broken at a limit. A rule with the mark "chosen in this record" comes from the work on #1166. Terms follow [CONTEXT.md](../../CONTEXT.md).

## Decision

1. **The look stands before the store.** `checkedVersionOf` checks, reads, draws, and looks. Only then does a caller store the version. So a page that nobody looked at has no row, no card, and no Open button.
2. **The look is its own model call** (chosen in this record). It has the Model Task `page_look`, on the primary route of the Instance. It gets the words of the Owner, the request, the name, and the pictures, and it answers with one tool call that lists the problems.
3. **Billy says what the Owner wants to see** (chosen in this record). The op `make` needs `request`. The look compares the picture with it, and with the words of the Owner first: the proof on the real Instance ([#1173](https://github.com/kacperborowieckb/billy/issues/1173)) had a page of the week with no calendar, and `request` was as narrow as the page. On the second try, Billy named the calendar as left out, with a reason that was not true. So the look also gets the connected services that a new page reads and leaves out, and judges each reason with the words of the Owner.
4. **A problem refuses the page.** Billy gets the problems as a tool result, repairs the layout, and calls `make` again. Code changes no layout.
5. **The look sees the whole page on a phone** (chosen in this record). Code draws one picture for each phone screen, at most `maxPagePhoneScreens` (8). A longer page gives its start and its end.
6. **A run has a number of repairs** (`maxPageRepairsPerRun`, 2, chosen in this record). A run is one chat Turn or one whole job. The count is the looks of the run in Usage without the versions that the run stored, so a restart does not reset it.
7. **No look means no page** (chosen in this record). At the repair limit, at the Owner Cost Limit, with no picture, and with no report of the look, nothing is stored. Billy is told to make no page again now, to answer in another form, and to say that the page did not work.
8. **An Update gets no look** (chosen in this record). It writes no new version: the layout stays the one that Billy saw, and only the values change, as they do at each open. The job of an Update cannot change a layout, so a look could only throw away a good result. Code still draws the new values and refuses a problem that the renderer reports.

## Reasons

- The chat history stays small. The pictures are read one time and are not sent again with each later step of the Turn.
- The two ways to make a page, the chat and a job, get the same look with no change to the Turn loop.
- Usage already has one row for each model call, so the count and the cost need no new table.

## Rejected options

- **The picture as the result of the tool, in Billy's own Turn.** Each later model step would pay for each picture again, a job and a chat Turn would need new parts for pictures in tool results, and code could not know if Billy looked before he sent the page.
- **A look after the card.** The Owner could open a broken page.
- **A check with code in place of a model.** Code can find text over text, but not a page that does not answer the request.

## Known limits

- The look sees the light theme, the first tab of `<billy-tabs>`, and the values of this moment. Another value can still break a layout at a later open.
- The middle of a page over 8 screens has no picture.
- The look is a model. It can miss a problem, and it can refuse a good page.
- A look whose model call failed has no Usage row, so it does not count as a repair. Two pages that one model step makes at the same time can count each other. No page is stored without a look in either case.
- The local Worker draws with Google Chrome, not with Browser Run.

## Revisit if

- Billy often stops at the repair limit with a page that a person finds good.
- Owners get pages that are broken in the dark theme or behind a tab.
