# 0164: The code of the Owner never reaches a model

Status: accepted

Date: 2026-12-27

Issue [#1265](https://github.com/kacperborowieckb/billy/issues/1265), part of the spec [#1253](https://github.com/kacperborowieckb/billy/issues/1253). It adds one more click to [0161](0161-the-one-send-of-a-form.md) and one more use of the open page to [0163](0163-one-errand-keeps-its-page-and-its-path.md). The current rules are in [Browser](../areas/browser.md#the-code-that-a-site-sends).

## Decision

1. **Code takes the code out of the message at the door.** `receiveInAgent` changes the message of the Owner before the Personal Agent stores it. So the Inbox, the Display transcript, the Conversation, the Journal, the Traces, and each model request get the message with a mark in place of the code. No later step has to hide it.
2. **Only when code expects one:** while a send runs, while a question about a code is open, and for the hold time after a question that ended with no confirmation. At all other times no message changes.
3. **Three kinds of message.** A message with only the code makes no Turn. A message with a code and other words goes on with the mark `[code for <host>, already taken from this message]`. When code cannot know which number is the code, it enters nothing, and the model gets a mark that asks for the code alone, or a mark that says that it is too late. Dates, times, amounts, phone numbers, addresses of pages and mails, and numbers with fewer than 4 digits in such a message stay.
4. **The code is only in memory.** It goes from the message to the field of the page. No table has a column for it. The row `background_job_form_codes` holds the host, the link, the end time, and the number of questions.
5. **The page after the send stays open.** It is the same page and the same connection, held with the name `CodePage`. When it is gone, code never opens it again, because that can send the form again.
6. **One gated click for each code.** Code types the code only in the one code field of a page on the host of the card. The values and the code are held as in 0161, and each request that an earlier gate let out is refused. So the click of the code cannot send the form again.
7. **A code that signs in stops the errand,** as before: a page with a password field, or with new words about a login, a registration, or an account. Code checks this again before each entry. The same is true for a page with no single code field and no single button for it, for a payment or an identity field, and for a page where the button of the form is still beside the form.
8. **Two questions at most.** A wrong code gives one new question with a new hold time. After the second one, the form is not confirmed.
9. **The site decides the words,** with the function of the send. `confirmed` needs a sentence of the site about the form after the code. The sentence must name the form, for example the booking or the message. A sentence that only the code, the phone number, the mail address, or an account is confirmed is not enough.

## Reasons

- A mask at each store and each model call is many places, and one new place without it leaks the code. At the door there is one place.
- A model that reads "482913" cannot help with it. Code knows the field, the button, and the host from the page.
- The Owner writes the code as people do: alone, with "the code is", or with a question behind it. The words must still get an answer.

## Rejected options

- **A tool of the model that enters the code.** The code is then in the model request, the Trace, and the Conversation.
- **A field in the app or a web page for the code.** It is safe, but most Owners read Billy in Telegram, and the code comes there in one message.
- **Repeat the send after a lost page to get a new code.** The site already has the first form.

## Known limits

- The chat of Telegram and the display of the phone keep the message that the Owner wrote. Code changes only what Billy stores.
- A voice message or a picture with the code goes to a model, because code cannot read it.
- A code of only small letters is not found, and a page with one box for each digit ends as not confirmed.
- Another Browser Task closes the page, as in 0163. The Owner then gets the link.
- After a restart, the Owner hears of the lost page when they type the code, or 2 minutes after the end of the hold time.
- When Billy asked for no code, a code that the Owner types all the same is an ordinary message. So it is after a code page that Billy cannot use, and after a send that ended as not confirmed before the code page came.

## Revisit if

- Sites often use one box for each digit.
- Owners often send the code as a picture.

## Rollback

Set `browserPageHoldMillis` to 0. Billy then says that it cannot enter the code and gives the link, and the page of a form does not stay open. The migration only adds a table.
