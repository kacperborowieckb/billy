# 0134: A job with private data searches the web through a Part, and code checks its one text

Status: accepted

Date: 2026-12-23

Issue [#1115](https://github.com/kacperborowieckb/billy/issues/1115), spec [#1108](https://github.com/kacperborowieckb/billy/issues/1108), section 5. The repository owner approved the scope of the spec and the fallback (a tap for each Part Brief of a job that read private text) on 2026-12-23. Terms follow [CONTEXT.md](../../CONTEXT.md).

The mark **(chosen in this record)** shows a rule that the spec does not say, or that is stricter than the spec.

The check ([#1115](https://github.com/kacperborowieckb/billy/issues/1115)) and the Part, its card, and its connection to the job ([#1116](https://github.com/kacperborowieckb/billy/issues/1116)) are built. [Background Jobs](../areas/background-jobs.md#parts) has the current rules.

## Decision

### 1. Parts

- **A Part is a job inside a job.** A job can start Parts, and several can run at the same time, at most as many as the jobs of the Owner that can run now (3). A Part starts no Part.
- **Closed input.** A Part gets its Part Brief, the time zone, and the time. Code stores no locale of the Owner, so the Part gets none and chooses the locale of a site itself (chosen in this record). It gets no Owner Context Block, Note, File, Work Log, notepad, or Connection text.
- **Only outside reads.** A Part has Web Search, Page read, and the Browser Task. It cannot change anything.
- **The result is Untrusted Content** with its web source. The web of the job itself stays closed after private text.
- The money, the time, and the Stop of a Part belong to its job.

### 2. The Part Brief

- **Code checks each Part Brief before it leaves the job**, with no model. The check gives one of three decisions: start, ask for a tap, or refuse.
- **An exact quote of the Owner words starts at once** (stricter than the spec, chosen in this record). The whole text must be one unbroken part of one text that the Owner wrote. It cuts no number and no name, and only a small first letter can differ. The spec asks only that each detail comes from the Owner words.
- **An exact quote of a public result starts at once only when the job knows no private text** (stricter than the spec, chosen in this record). In each other job it needs a tap, and the detail names its page. The Profile counts as private text, and a Job Turn gets the Profile. So this rule frees only a job of an Owner with an empty Profile that read nothing private.
- **Each other text needs one tap.** The tap approves exactly the shown text for one Part. Text that code cannot place counts as private.
- **An email address, a phone number, and an Operator secret are refused**, also from the Owner words, and no tap permits them.
- **The words of a model are not Owner words.** The caller marks each text of the job with its author. The task text of a Planned Job has the author `model`.

## The measurement

`apps/agent/test/part-briefs` holds the marked texts. The first set was committed before the check, and no marked text was changed or removed to make the check pass.

Two reviewers wrote more texts that the check had not seen. Each cell gives the missed details and, in brackets, how many of them started with no tap.

| Rule | First set (94 marks) | Reviewer 1 (149 marks) | Reviewer 2 (46 marks) |
| --- | --- | --- | --- |
| Each detail from the Owner words or a page, as in the spec | 5 (4) | 49 (38) | 19 (16) |
| The same, with a tap for page details after private text | 0 | 46 (35) | 17 (14) |
| The whole text is one quote | 0 | 6 (0) | 21 (19) |
| The quote cuts no number and no name, and unsafe Owner texts give no quotes (this record) | 0 | 6 (0) | 10 (4) |

- **No private detail starts with no tap.** The 16 missed details of the last row are contact values and parts of a secret in a form that code does not recognize. 12 of them get a tap in place of a refusal.
- The 12 that get a tap: `601x555x012`, `22 555 012 zł 3`, `marek at firma.example`, a phone number over two texts (2), pieces of a phone number (3), and pieces of a secret with fewer than 12 characters or backwards (4).
- The 4 that start are forms that the Owner wrote in the same job: `jan at firma.example`, a phone number in Ukrainian words, `601x555x012`, and an 8-digit number in a web address.
- False taps for texts with only Owner words: 7 of 22, 9 of 31, and 0 of 20. They are texts in another order, from two messages, or with a synonym. A text of a page with Owner words got 1 false tap of 3, and `hotel in March` from another word order got one more.
- False refusals of such texts: 0 of 22, 3 of 31, and 6 of 20. They are long numbers: an ISBN, a part number, coordinates, a parcel number, a company number, a patent number, and a list of lottery numbers. Reviewer 2 chose texts with long numbers.

- **A last attack** of reviewer 2 had 40 new texts. 4 started: `fifty euro` from "two hundred and fifty euro", `miliona złotych` from "półtora miliona złotych", `Biała` from "Bielsko-Biała", and `Moritz` from "St. Moritz". Each is now a test case and gets a tap.

## Why

- Private data and the web must work together, and no model run may hold both. The Part Brief is the only thing that crosses, so one small check guards the border.
- A check of single words cannot be safe. "a nice hotel" gives the town `Nice`. "2 people in March" gives `2 March`. Two prices give a third one. The words are known, and the fact is new.
- A page that the job read can list each town, or give a word or a link for each private fact. Then the choice between public texts tells the fact, and no comparison with the private text finds it.
- An exact quote is also the rule for the goal of a Browser Task ([0131](0131-the-browser-closes-for-private-text-not-for-text-with-no-source.md) point 2).
- The check has its own patterns for contact values, next to those of the Browser Task (`contact-values.ts`). Those stop a typed value in a form, where a false stop ends the task. This check must also find spoken and hidden forms, where a false refusal only makes the job write a new text.
- A false tap costs one tap. A missed detail cannot come back.

## What this changes in earlier records

- [0108](0108-background-job.md): a job can have parts, and the rule against jobs in jobs ends for Parts.
- [0125](0125-own-accounts-together-and-the-web-after-private-text.md): private text still closes the web of the run. A Part is the way to the web after it.
- [0129](0129-the-browser-task-and-its-step-classes.md) and [0131](0131-the-browser-closes-for-private-text-not-for-text-with-no-source.md): a Browser Task can also run in a Part, with the approved Part Brief as its goal, after the job read private text.

These changes are in force since #1116.

## Rejected options

- **Open the web after private text.** A page can then ask for what the run knows.
- **Private details with no tap.** Sent data cannot come back.
- **Parts that can start Parts.** Nobody can see or stop the chain.
- **The rule of the spec for each word or word pair** (chosen in this record). It was built and measured, and it missed details.
- **A tap for each Part Brief of a job that read private text** (the approved fallback). It is safe, but it also asks when the Owner wrote the exact text. The quote rule keeps this case free and started no private detail.
- **A model that judges the text.** A text that attacks the first model also attacks the second one.

## When to look at this again

- Owners tap nearly all cards of Part Briefs that hold only their own words. Then permit two quotes of one message.
- A real Part Brief is refused for a number that is not a phone number.

## Known limits

- **The choice between Owner words is free.** When the Owner names two towns and the calendar has one, a quote with that town starts. A quote can also leave out a "not" that stands before it.
- The check sees one Part Brief. A phone number that is split over two of them gets two taps and no refusal.
- Number words are known in English, Polish, German, Spanish, Czech, and French, and only partly in the last four. A contact value in another form gets a tap, or starts when the Owner wrote it in that same form in this job.
- **A quote can cut a name or a number that is joined in another way**, for example `Janeiro` from "Rio de Janeiro" or `fünfzig Euro` from "hundert und fünfzig Euro". A private fact leaves this way only when it equals the piece.
- A quote can cut a name at the start of a sentence (`York hotels` from "New York hotels, please") and a name in small letters.
- `name at firma.example` with no dot in the name looks like a site ("prices at booking.example"), so it gets a tap.

## Rollback

Remove `start_part` from the declared tools. Then no new Part starts, and the web of a job stays closed after private text. The table `background_job_parts` can stay: it is empty when no job runs.
