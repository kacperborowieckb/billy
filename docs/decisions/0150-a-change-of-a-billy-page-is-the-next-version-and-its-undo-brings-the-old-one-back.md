# 0150: A change of a Billy Page is the next version, and its undo brings the old one back

Status: accepted

Date: 2026-12-24

Issue [#1171](https://github.com/kacperborowieckb/billy/issues/1171), part 8 of spec [#1160](https://github.com/kacperborowieckb/billy/issues/1160). The repository owner decided in the spec that a change needs no approval, that an undo brings the old version back, that "Ask Billy about this page" is on each page, and that the Owner can delete a page in words. A rule with the mark "chosen in this record" comes from the work on #1171. Terms follow [CONTEXT.md](../../CONTEXT.md).

## Decision

1. **A change is `Undoable` and runs with no tap.** The same holds for a delete. After untrusted File text, both wait for the Owner, as each other change does.
2. **A change makes the next version** through the same checks and the same look as a new page. A refusal leaves the page as it is.
3. **A version number is never used again** (chosen in this record). After an undo of version 2, the next change makes version 3.
4. **A card names the page, not a version.** So each earlier card opens the newest version.
5. **An item leaves a result of research by its place** (chosen in this record). Billy names the place, and code takes the item out. Billy does not write the rest of the result again.
6. **A delete hides the page** (chosen in this record). Its versions stay for the undo, and a Forget still reaches them. The copies of the page stay, because each is a dated File of the Owner.
7. **A change of the Owner wins over an Update that runs** (chosen in this record). The new result goes to each version with the same research. A change that code did not store yet when the result comes is refused, and Billy makes it again on the new result. When the Owner took items out, or undid that, after the job started, the result is refused, and the page says to tap Update again.
8. **The words of the Owner in a change go to the next Update** (chosen in this record).
9. **"Ask Billy about this page" is a reply to the page.** In the app, the page is the reply target of the next message. In Telegram, a Mini App cannot write in the chat as the Owner, so Billy sends a question that opens the reply field (chosen in this record).

## Reasons

- A page shows records and changes none, so a wrong change costs one sentence of the Owner. A tap for each change would cost more.
- The phone and an open page compare the version number. An equal number with other content would show an old page as the new one.
- A model that writes 20 items again to take out one can change the other 19. The numbers of a page come from its sources ([0142](0142-the-values-of-a-billy-page-come-only-from-its-sources.md)).
- An Update that runs for minutes must not undo what the Owner said while it ran.
- The Owner reads "the second one" on the page and says it in the chat. Without the page in the context, Billy must guess the page.

## Rejected options

- **Stop the running Update at a change.** Most changes touch only the layout, and the Owner tapped Update for a reason.
- **Delete the rows of the page at once.** Then the delete has no undo, and it needs a tap. Forget is the way to remove content.
- **Delete the copies with the page.** The Owner asked for each copy, and it can be the only record of that day.
- **A text field on the page.** The spec keeps actions on a page out, and the chat has the voice, the history, and the undo.

## Known limits

- When the job of an Update already gave its result and the Owner takes an item out before the job ends, the new result goes only to the version before the change.
- The app part has no proof on a real iPhone. [#1173](https://github.com/kacperborowieckb/billy/issues/1173) has it.

## Revisit if

- Owners ask to see or to bring back a version that is older than the undo reaches.
- Owners ask why an item that they took out comes back after an Update.
