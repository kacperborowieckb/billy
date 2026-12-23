# 0134: A job with private data searches the web through a Part, and code checks its one text

Status: accepted

Date: 2026-12-23

Issue [#1115](https://github.com/kacperborowieckb/billy/issues/1115), spec [#1108](https://github.com/kacperborowieckb/billy/issues/1108), section 5. The repository owner approved the scope of the spec and the fallback (a tap for each Part Brief of a job that read private text) on 2026-12-23. Terms follow [CONTEXT.md](../../CONTEXT.md).

The mark **(chosen in this record)** shows a rule that the spec does not say, or that is stricter than the spec.

The check is built. No Part exists yet: [#1116](https://github.com/kacperborowieckb/billy/issues/1116) builds the Part, the card, and the connection to the job. [Background Jobs](../areas/background-jobs.md#the-check-of-a-part-brief) says what is built.

## Decision

### 1. Parts

- **A Part is a job inside a job.** A job can start Parts, and several can run at the same time, at most as many as the jobs of the Owner that can run now (3). A Part starts no Part.
- **Closed input.** A Part gets its Part Brief, the locale, the time zone, and the time. It gets no Owner Context Block, Note, File, Work Log, notepad, or Connection text.
- **Only outside reads.** A Part has Web Search, Page read, and the Browser Task. It cannot change anything.
- **The result is Untrusted Content** with its web source. The web of the job itself stays closed after private text.
- The money, the time, and the Stop of a Part belong to its job.

### 2. The Part Brief

- **Code checks each Part Brief before it leaves the job**, with no model. The check gives one of three decisions: start, ask for a tap, or refuse.
- **An exact quote of the Owner words starts at once** (stricter than the spec, chosen in this record). The whole text must be one unbroken part of one text that the Owner wrote. Only a small first letter can differ. The spec asks only that each detail comes from the Owner words.
- **An exact quote of a public result starts at once only when the job knows no private text** (stricter than the spec, chosen in this record). In each other job it needs a tap, and the detail names its page. The Profile counts as private text, and a Job Turn gets the Profile. So this rule frees only a job of an Owner with an empty Profile that read nothing private.
- **Each other text needs one tap.** The tap approves exactly the shown text for one Part. Text that code cannot place counts as private.
- **An email address, a phone number, and an Operator secret are refused**, also from the Owner words, and no tap permits them.
- **The words of a model are not Owner words.** The caller marks each text of the job with its author. The task text of a Planned Job has the author `model`.

## The measurement

`apps/agent/test/part-briefs` holds the marked texts. The first set was committed before the check, and no marked text was changed or removed to make the check pass.

| Rule | First set (94 marks) | Texts of a reviewer (149 marks) |
| --- | --- | --- |
| Each detail from the Owner words or a page, as in the spec | 5 missed | not measured |
| The same, with a tap for page details after private text | 0 missed | 46 missed, 36 of them with no tap |
| The whole text is one quote (this record) | 0 missed | 6 missed, 0 of them with no tap |

- The 6 are contact values and a part of a secret in a form that code does not recognize, for example `601x555x012`. They get a tap in place of a refusal.
- False taps for texts with only Owner words: 7 of 22 in the first set, and 9 of 31 in the texts of the reviewer. They are texts in another order, from two messages, or with a synonym.
- False refusals: 0 of 22, and 3 of 31: an ISBN, a part number of 10 digits, and coordinates.

## Why

- Private data and the web must work together, and no model run may hold both. The Part Brief is the only thing that crosses, so one small check guards the border.
- A check of single words cannot be safe. "a nice hotel" gives the town `Nice`. "2 people in March" gives `2 March`. Two prices give a third one. The words are known, and the fact is new.
- A page that the job read can list each town, or give a word or a link for each private fact. Then the choice between public texts tells the fact, and no comparison with the private text finds it.
- An exact quote is also the rule for the goal of a Browser Task ([0131](0131-the-browser-closes-for-private-text-not-for-text-with-no-source.md) point 2).
- A false tap costs one tap. A missed detail cannot come back.

## What this changes in earlier records

- [0108](0108-background-job.md): a job can have parts, and the rule against jobs in jobs ends for Parts.
- [0125](0125-own-accounts-together-and-the-web-after-private-text.md): private text still closes the web of the run. A Part is the way to the web after it.
- [0129](0129-the-browser-task-and-its-step-classes.md) and [0131](0131-the-browser-closes-for-private-text-not-for-text-with-no-source.md): a Browser Task can also run in a Part, with the approved Part Brief as its goal, after the job read private text.

These changes come into force with #1116.

## Rejected options

- **Open the web after private text.** A page can then ask for what the run knows.
- **Private details with no tap.** Sent data cannot come back.
- **Parts that can start Parts.** Nobody can see or stop the chain.
- **The rule of the spec for each word or word pair** (chosen in this record). It was built and measured, and it missed details.
- **A tap for each Part Brief of a job that read private text** (the approved fallback). It is safe, but it also asks when the Owner wrote the exact text. The quote rule keeps this case free and missed nothing.
- **A model that judges the text.** A text that attacks the first model also attacks the second one.

## When to look at this again

- Owners tap nearly all cards of Part Briefs that hold only their own words. Then permit two quotes of one message.
- A real Part Brief is refused for a number that is not a phone number.

## Known limits

- **The choice between Owner words is free.** When the Owner names two towns and the calendar has one, a quote with that town starts. A quote can also leave out a "not" that stands before it.
- The check sees one Part Brief. A phone number that is split over two of them gets two taps and no refusal.
- Number words are known in English, Polish, German, Spanish, Czech, and French, and only partly in the last four. A contact value in another form gets a tap, or starts when the Owner wrote it in that same form.
- `name at firma.example` with no dot in the name looks like a site ("prices at booking.example"), so it gets a tap.

## Rollback

The check has no store and no caller. Remove `apps/agent/src/part-brief`.
