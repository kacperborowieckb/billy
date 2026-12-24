# 0148: A file is a dated copy of a Billy Page

Status: accepted

Date: 2026-12-24

Issue [#1170](https://github.com/kacperborowieckb/billy/issues/1170), part 7 of spec [#1160](https://github.com/kacperborowieckb/billy/issues/1160). The repository owner decided on 2026-12-24 that a file of a page is a dated copy, and that the page stays the main result. A rule with the mark "chosen in this record" comes from the work on #1170. Terms follow [CONTEXT.md](../../CONTEXT.md).

This record supersedes [0106](0106-file-intake.md) in part: a File can also come from Billy, and code draws it.

## Decision

1. **A copy is a File that never changes.** It has the values and the times of one moment. Its row has the origin `billy_page` and the Trust Level of the page and its values. A link names the page, the version, and the records in the copy.
2. **Three forms: a PDF, a picture, and a CSV.** The CSV has the tables of the page, then each source with its time. Billy makes no other form of file. A page with no table gives no CSV and says so.
3. **The page stays.** When the Owner asks only for a file, Billy makes the page and then its copy.
4. **Share copies what the page shows.** The request names the version, and the read time and the problem of each source. When the store has another version or time, code makes no copy and says so (chosen in this record). A copy that the Owner asks for in words reads the sources again first. A result of research is not read again, so its copy shows the date of the result.
5. **Code draws each copy with the renderer in Browser Run**, with no network and with no model. The Owner Computer draws no copy. The table of a CSV also comes from the drawn page, so it cannot differ from the page (chosen in this record).
6. **A PDF opens only links that are in the data of the page** (chosen in this record). Any other link of the layout has no address in a copy.
7. **A copy is always light** (chosen in this record), because it goes to paper and to other people.
8. **A text cell that a spreadsheet can read as a formula gets a `'` before it** (chosen in this record). The CSV has a UTF-8 mark, commas, and raw numbers.
9. **The row and its link come before the bytes.** While the bytes are on their way, the link has the purpose `unfinished`, and no search offers the File. When the write fails, code deletes the row and the object. The card picture follows the same rule.

## Reasons

- A file that changes after the Owner sent it is not a proof of what was true. A file with no date looks true when it is old.
- A copy with other values than the page on the screen is a wrong number that looks true.
- A File that Billy makes can hold text of strangers. In a spreadsheet, such text can run as a formula.
- Forget finds a File by its row and its link. An object with no row stays in R2.

## Rejected options

- **A CSV from the sources.** The sources have fields that the page does not show, and their form is not a table.
- **A copy at each open.** Most opens need no file, and each copy costs browser time.
- **The colors of the phone in a copy.** A dark PDF does not print well.
- **Word and Excel files.** The spec leaves them out.

## Known limits

- A Background Job makes no copy. It makes the page, and the Owner shares it or asks for the file in the chat.
- A copy that left Billy (in the Telegram chat or in another app) cannot be deleted by a Forget. The Forget preview says that messages in Telegram stay.
- The share sheet on a real iPhone needs its own proof in [#1173](https://github.com/kacperborowieckb/billy/issues/1173).
- A spreadsheet that splits only at semicolons shows the CSV in one column, until the person picks the comma.

## Revisit if

- Owners ask for another form of file.
- Share refuses often because another open read newer values.
