# 0147: A page from research keeps its result, and Update is a job with the same goal

Status: accepted

Date: 2026-12-24

Issue [#1169](https://github.com/kacperborowieckb/billy/issues/1169), part 6 of spec [#1160](https://github.com/kacperborowieckb/billy/issues/1160). The repository owner decided on 2026-12-24 that a page can show the result of research with its date, that only a tap of the Owner starts new research, and that a failed Update leaves the old result. A rule with the mark "chosen in this record" comes from the work on #1169. Terms follow [CONTEXT.md](../../CONTEXT.md).

## Decision

1. **A new Page Source kind `research` holds a result that a Background Job wrote** (chosen in this record). It is the one exception to [0142](0142-the-values-of-a-billy-page-come-only-from-its-sources.md): no code can read the result again. Only a job can declare it, and a page has at most one. The chat has no such kind, so a page from research is always the work of a job, and the chat stays free.
2. **Code keeps what it can check.** Code writes the date. Code refuses a link that is not a Found URL of the job, a picture that the job did not take, and a result over the size limit of a Script result.
3. **The version freezes the request, not the answer.** It keeps the goal, the earlier words of the Owner, the forwards, and the Files of the job, the results of earlier jobs that it read ([0151](0151-a-job-gets-the-results-of-earlier-jobs-and-a-web-result-keeps-its-sources.md)), the names and types of the fields of the result, and the trust facts of the job at that time.
4. **Update is one tap that starts one normal job.** The job has the origin `owner_message`, the page as its subject, and the frozen request as its start. A second tap finds the running job. The places, the Owner Cost Limit, Stop, and the Job limits are those of each other job.
5. **The job gives the new result, and the end of the job shows it** (chosen in this record). `billy_pages` with the op `update` checks the result and draws the card, and keeps both in the row of the job. The transaction that records the job as done writes them to the page. So a job that fails or is stopped after it gave a result changes nothing. The same transaction checks that the page still has the version that the job read.
6. **The job does not get the old result** (chosen in this record). It gets the field names, so the layout still fits.
7. **The Update job starts with the trust facts of the job that made the page** (chosen in this record). The field names are the only text of that job in it. So it can search the web as that job could, and it stays closed where that job was closed.
8. **The Update control is outside the sandboxed page** (chosen in this record). The document around the page draws it in Telegram, and the screen draws it in the app. The layout cannot draw it, hide it, or start it. A page still shows and does not act.

## Reasons

- A result that a model writes can be wrong, and code cannot read it again. The date and the links are what the Owner uses to check it, so code owns the date and checks the links.
- With the old result in its context, a model can copy an old number and give it a new date. Then a wrong number looks true.
- One engine for each job means that an Update has the same limits, the same Stop, and the same messages as work that the Owner asks for in words.

## Rejected options

- **An Update that writes the page at once.** A job that fails later would leave a result that it did not confirm.
- **An Update that starts at each open.** An open would cost money and time, and the Owner did not ask for it.
- **A button in the layout.** The layout is text that a model wrote after it read the web.
- **An Update that starts with no source of its outside text.** Then each Update waits for a tap before its first web search.

## Known limits

- Code does not compare the facts and the numbers of a result with the pages that the job read.
- The date is the time when the job wrote the result, not the time of each page that it read.
- When the job that made the page read an account of the Owner, an Update asks before it searches the web, as that job would.
- An open page does not change when the job ends. The Owner opens or refreshes it.
- A Forget of a message that asked for the page removes the page, because the version holds the words of the Owner.
- A page picture of the result is in the page as data, so many large pictures make the page slow to open.

## Revisit if

- Owners ask for an Update that runs on its own at a fixed time.
- A page needs two results with their own dates.
