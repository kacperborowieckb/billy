# 0142: The values of a Billy Page come only from its sources

Status: accepted

Date: 2026-12-24

Issue [#1165](https://github.com/kacperborowieckb/billy/issues/1165), part 2 of spec [#1160](https://github.com/kacperborowieckb/billy/issues/1160). The repository owner decided on 2026-12-24 that a page shows only values that a source gave, and that code checks it. A rule with the mark "chosen in this record" comes from the work on #1165. Terms follow [CONTEXT.md](../../CONTEXT.md).

## Decision

1. **Billy writes the layout and declares the sources. Code reads the values.** The model never writes a value into a page, and it does not get the values back when it makes one.
2. **A source is one declared read with a name, a label, and a kind** (chosen in this record). The first kinds are `query` (the query language of a Routine) and `script` (a Script over frozen Snapshots). Both use the code that already answers the chat. A new kind is one more member of the union, and nothing else on the page knows the kind.
3. **Code refuses to store a page whose layout or labels hold a typed number,** and it gives Billy the number and the reason. The check is strict: each digit in the text that a person can see counts, also in a date, a unit, or a heading. Digits directly after a letter, such as in "PM2.5" or "B12", are part of a name (chosen in this record).
4. **A page is stored only after each source answered one time.** So a page has last values from its first minute, and Billy corrects a wrong query before the Owner sees it (chosen in this record).
5. **An open reads each source on its own.** A source that fails keeps its last value with the time of that value and the reason. The others are not delayed.
6. **An open runs no model.** It counts the cost of a Script run in Usage. At a reached Owner Cost Limit it reads nothing and shows the last values with the reason.

## Reasons

- A number that a model wrote can be wrong, and it stays the same when the records change. A page looks exact, so a wrong number there does more harm than in the chat.
- A strict check has no list of permitted numbers to keep. The way out is always the same: put the number in a source and name it.
- One read function for each kind means that the picture, the first values, and each open cannot disagree.

## Rejected options

- **A check that compares each number with the values.** A number that is equal today is wrong tomorrow.
- **A prompt rule only.** Nothing fails when the model forgets it.
- **Permit dates or years in the text.** "Race on 12 April" goes out of date in the same way as a total.

## Known limits

- The page name is not checked: it is a title that the Owner sees in the chat, and Billy changes it with the page.
- A number in words, a CSS counter, a CSS custom property that `content` shows, and the geometry of an SVG drawing are not found.

- A constant that a Script returns exactly as it is typed, and a typed day after today, are refused since [#1172](https://github.com/kacperborowieckb/billy/issues/1172), because the real model typed a target and a race day from a Note. Another constant that the Script changes first, or only computes with, is not found.

## Revisit if

- Owners ask for pages with fixed facts, for example a printed plan. Then add a source kind for a value that the Owner gave.
