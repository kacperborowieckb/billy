# 0158: Form actions of the browser: a step with an unknown effect needs a tap, and a Form Card sends one exact form

Status: accepted

Date: 2026-12-26

Spec [#1253](https://github.com/kacperborowieckb/billy/issues/1253). Terms follow [CONTEXT.md](../../CONTEXT.md). [#1256](https://github.com/kacperborowieckb/billy/issues/1256) built items 1 to 4. [#1258](https://github.com/kacperborowieckb/billy/issues/1258) built items 5, 9, and 11. [#1259](https://github.com/kacperborowieckb/billy/issues/1259) built items 6 to 8, as [0161](0161-the-one-send-of-a-form.md) says. The current rules are in [Browser](../areas/browser.md#the-class-of-a-step).

[0129](0129-the-browser-task-and-its-step-classes.md) asks for a new decision before the first `commit` step can run, and [0130](0130-site-identity.md) asks if Billy then signs. This is that decision. It changes items 6 and 7 of 0129.

## Decision

1. **A step is a `look` only when code knows that it has no lasting effect:** it navigates, searches, filters, closes or opens a part of the page, or chooses an option. Each other step is a `commit`. Before, a step was a `look` when code found no personal field.
2. **The rule also holds with no `form` element.** A page that asks for a personal detail anywhere outside a form of its own makes each button that only "goes on" a `commit`.
3. **The model can make a step stricter and never less strict.** It can say that a click sends something. Code then stops the click. It has no way to say that a step is safe.
4. **No step runs inside a frame of another site.** A look names the host of a frame that holds a form, as a link. A click on it opens the address of the frame as a page, and each step there gets its class. The rule for addresses does not change: the address comes from the page that the task saw, as for each other link.
5. **The model of a Browser Task never runs a `commit`.** It can only hand over a Prepared Form.
6. **One tap on a Form Card sends one exact form.** Code writes the card, and it shows the host and all that is sent. No Grant can cover it, and words are not an approval.
7. **Code compares before the click.** A difference in what the Owner gets, pays, or agrees to stops the send and leads to a new card.
8. **One click, never repeated.** Without a confirmation on the page, the result is `unconfirmed`.
9. **A step that needs a password, a payment, an identity number, or a file stops the errand**, and so does a CAPTCHA.
10. **Billy's Chrome still does not sign its requests** (the review of 0130). A form with no login gives the site the real details of the Owner, so the site knows for whom it is. Billy still never says that he is a person.

11. **The safe click** (the owner, 2026-12-27). Billy can click a button or a link whose effect code does not know, while code blocks each request with which the page can send data. When the form opens, the task goes on. When it does not, the task stops with the reason and the link.
    - The block starts before the click and stays until the browser closes. So a request that it stopped cannot leave later.
    - Never when the page holds a value of the Owner, and never when code knows that the step sends something, pays, or has another lasting effect. These steps stay a `commit`.
    - No model can turn it on for such a step, and no model can turn the block off.
    - Only an engine that proved the block has it. That is `computer`. With `browser-run`, unknown still means a tap.

## Reasons

- A missed effect costs more than one more question. In the trial, the old rule let the last button of 3 of 6 real contact pages through, because these pages have no `form` element.
- The words of a button are the best evidence that a page gives about its effect. A page can lie with them. So a harmless word never opens a form with personal fields, and no personal detail is on the page before the tap.
- A tap covers only what the card shows. The Owner cannot approve what they did not see.

## How the block works

| Way to send | What stops it |
| --- | --- |
| Each HTTP request other than `GET` and `HEAD`, also a form, a beacon, a request of a worker, and one with `keepalive` | Chrome gives each request to code before it leaves, and code refuses it |
| A message of a WebSocket | A network rule of Chrome in each page, frame, and worker. Then code closes each socket that is open |
| WebTransport, WebRTC, WebSocketStream, background fetch | They do not exist for the page: a script removes them before the first script of the page runs, in each frame and worker |
| Reports that Chrome itself sends (the Reporting API) | Chrome starts with this feature off |

- **Why code closes the open sockets.** The network rule only holds a message back. The proof found that Chrome sent a held message when the frame with the socket went away. A closed socket has no message to send later.
- **When a part of the block fails, the click does not run.** The step fails, and nothing was clicked.
- **The proof has no model.** `pnpm control browser senders` tries 24 ways to send on the booking site with a real Chrome. Each way first sends with no block, so that the check can see it, and then sends nothing with the block ([verification](../verification/agent.md#the-block-of-the-safe-click)).

## How code knows

`tap-reason.ts` decides from facts of the page: the words of the element, its form and the method of the form, the personal fields around it, the cookie dialog or the vote that it is in, and its role. `control-words.ts` holds the words in Polish, English, and German. A button whose words are in no list is unknown, so it stops. A link with an address is the exception: it is a `look` unless its words name a lasting effect, because a link opens a page.

A button that books ("Rezerwuj", "Book") has an unknown effect, so only the safe click can run it. Some sites open their form with this word, but others use it on the last button, and a page can know the visitor by its address. The words do not tell code which one it is. A link with an address and such a word opens a page and stays a `look`.

## Rejected options

- **Words of the Owner as the approval.** A new option can have other terms.
- **A Grant.** A web page has no typed values that can bound it.
- **A model that judges if a step is safe.** The page writes the text that the model reads.
- **Code only for restaurants.** The safety rules are the same for each form.
- **A list of the words that open a form, in place of the block.** The same word is on the last button of other sites.
- **A block that ends after the click.** The page could keep the request and send it later.
- **Steps inside a frame.** The address of the frame opens as a normal page, and all steps then work.
- **A button in a group of similar buttons as a choice of an option.** Boxes of the layout counted as groups, so a button with a lasting effect could count as an option.

## Known limits

- **False stops.** On the 22 pages of the fixed set, 92 names of buttons and links stop with no lasting effect. Most are names of a service or a place on a button ("Strzyżenie męskie"), a button with no name, a login, and a button that opens a booking form. The numbers are in [the verification guide](../verification/agent.md#the-step-rule-on-real-pages).
- **A refused step still ends the task.** The model sees `stops` at such an element before it chooses, so it can take a different way.
- A link with an address can have an effect that its words do not name, for example in another language.
- A page can put a harmless word on a button that has an effect. The effect is then one with no personal data of the Owner.
- **A `GET` request can book.** The block lets a page load, because else no form opens. A site that books with a plain page load gets that booking from a safe click. Code cannot see this. An address with a word such as "confirm" or "cancel" stays a `commit`.
- **The block ends with its connection.** When the Durable Object of the machine dies in the middle of a session, Chrome can run for at most 60 seconds with no block. The page holds no value of the Owner at that time.
- **A site that sends data to open its form** cannot open it with the block. The errand then stops with the reason and the link.
- A site can act on a step that only chooses, for example it can hold a time for some minutes.

## Revisit if

- A step with a lasting effect counts as `look` on a real page. Add the page to the fixed set first.
- Real errands often stop at a name of a service or an option.
- Billy gets logins or payments, or a site asks Billy to identify itself.

## Rollback

Revert the change of #1256. The old rule comes back, and no data changes. To turn off only the safe click, set `canStopSending` of the engine `computer` to `false`: unknown then means a tap again.
