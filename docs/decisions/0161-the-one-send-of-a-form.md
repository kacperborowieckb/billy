# 0161: The one send of a form: one tap, one click, and no repeat by Chrome

Status: accepted

Date: 2026-12-27

Issue [#1259](https://github.com/kacperborowieckb/billy/issues/1259), part of the spec [#1253](https://github.com/kacperborowieckb/billy/issues/1253). It says how items 6 to 8 of [0158](0158-form-actions-of-the-browser.md) work. The current rules are in [Browser](../areas/browser.md#the-form-card-and-the-send).

## Decision

1. **The Form Card is a code card of a Background Job.** It is a Proposal with one button for each option, made by the tool `offer_form`. Code writes the text and freezes the number of the form, the option, and the ids of the Contact Details. The tool runs only from a tap on that card. A Grant, a Script, a Proposal of a model, an older card, and a typed "yes" cannot run it.
2. **After the tap, code works with no model.** It repeats the saved path in a new browser, or it uses the page that is still open ([0163](0163-one-errand-keeps-its-page-and-its-path.md)), compares the page with the card, types, compares again, and clicks one time.
3. **The send is claimed before the click.** `background_job_forms.send_started_at` changes one time from empty to a time, in the store of the Personal Agent. Only the run that made this change clicks. After a restart, an empty value means that nothing was sent, so code offers the form again. A set value means `unconfirmed`, and code never clicks again. The one other click after a send is the button of a page that asks for a code of the site, and it cannot send the form again ([0164](0164-the-code-of-the-owner-never-reaches-a-model.md)).
4. **Code stops the repeat of Chrome.** Chrome sends a form again by itself when a site closes a used connection before the first byte of its answer. So code holds the request of the click, closes each open connection of Chrome, and then lets the request go. It leaves on a new connection, and Chrome does not repeat such a request.
5. **The values of the Owner are held.** From the first typed character until the click, no request with data leaves the page. After the click, a request with data can go only to the host of the card.
6. **The site decides the words.** `confirmed` needs a sentence of the site on the new page. A request that the place confirms later is `requested`. An error, a question, the same form, a sentence such as "already booked", a request for money, or no known sentence is `unconfirmed`.
7. **A form with a time and no calendar date is only for its day.** "Tomorrow, 19:00" is another day after midnight, and the text of the page does not change. So the card ends with the day on which Billy prepared the form, and the send compares the day again.
8. **One Operator setting,** `BROWSER_FORM_SENDS`, turns off each send and keeps the look-ups and the errands.

## Reasons

- The store of the Personal Agent has one writer, so one change of one row is the simplest lock. A Workflow step or a queue can run again after a crash, and a second click can be a second booking.
- In Chrome 158, one click gave 2 or 3 received forms over HTTP and HTTPS when the connection dropped. The block of requests in the page saw only the first of them, because the repeat is in the network code below it. With closed connections, 20 of 20 runs gave exactly one form.
- A tap covers what the card shows. So code compares two times: before it types, because a changed offer needs no detail of the Owner, and after it types, because a page can change while code works.

## Rejected options

- **Keep the browser open between the card and the tap.** The machine costs money while it waits, and a card can wait for 7 days. [0163](0163-one-errand-keeps-its-page-and-its-path.md) later added a short wait of 15 minutes.
- **Ask the site if the first send arrived.** Each site has a different page for it, and most need a login.
- **Let the model read the result page.** The page can lie to the model. A list of sentences in code says "not confirmed" too often, and never "booked" with no sentence of the site.

## Known limits

- HTTP/2 lets a server refuse a request and say that it did not work on it. Chrome then sends it again. The site did not take the first one, so this is not a second form.
- A site with a human check, or with a form that sends to a different host, ends with nothing sent and the link.
- A confirmation in a language that is not Polish, English, or German is `unconfirmed`.
- A Stop during a send cannot call the click back. When the send had started, the Owner hears that it is not confirmed.
- The tap holds the Personal Agent of the Owner for the time of the send: usually less than half a minute, and at most about 3 minutes.

## Revisit if

- A new major version of Chrome gives more than one form in `pnpm control browser booking --switch connection_drops --local-chrome`.
- Many real sends end as not confirmed.

## Rollback

Set `BROWSER_FORM_SENDS` to `off`. Billy then prepares each form and gives the link. The migration goes only forward: it adds columns and a message kind. So turn the setting off, and do not go back to an earlier version while a message of the kind `form` waits.
