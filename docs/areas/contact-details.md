# Contact Details

The Contact Details are the exact full name, email address, phone number, and postal address of the Owner. Billy keeps them for a form ([spec #1253](https://github.com/kacperborowieckb/billy/issues/1253)). The reasons are in [decision 0159](../decisions/0159-contact-details-are-a-store-of-their-own.md).

## The store

- The table `contact_details` has one row for each value: its id, name (`name`, `email`, `phone`, `address`), exact value, source, source Event id, and the time when it ended. Each name has at most one current value.
- Billy keeps only these four. It keeps no date of birth, no number of a document, and no detail of another person.
- A change ends the current value and adds a new one. A delete ends the current value. An ended value stays for the undo and the mask until a Forget.
- The values are not in the Profile, the Owner Context Block, or a Turn Context Block. The model sees one only when it calls the tool, or when the Owner writes it.

## The tool

`contact_details` has the actions `read`, `set`, and `delete`. A read is `Read`. A set and a delete are `Undoable`.

- **Where a value comes from.** It is in the words that the Owner typed in the message of the Turn, with the same characters. Only the letter case can differ. Code refuses each other value as it refuses a [Standing Instruction](approvals-and-trust.md): a value from a forward, a mail, a page, a File, or the model.
- **From the Profile.** The call names a fact of the Profile. Code checks the value against the text of the fact in the same way. A value from the Profile never replaces a kept one.
- **A value that is cut short.** Code refuses a phone number when more digits of the same line go on directly before or after it, or when its `+` is left out. Spaces, brackets, dashes, slashes, and a full stop inside a number do not end it. Code refuses an email address when the same address goes on before or after it. An unclear case is refused too, for example two phone numbers with no `+` and only a slash between them: Billy then asks for the value alone.
- **What code cannot check.** Code cannot know where a full name or a postal address ends. It checks only that the value is in the words and starts and ends at a whole word. The model can keep "Zofia" from "Zofia Testowa", or an address with no city. Code also does not join a phone number that the Owner wrote on two lines.
- **The form of a value.** Code refuses a value that cannot be the named detail, for example a phone number with letters. It completes nothing.
- **Only in the chat.** The tool works only in a reply to a message that the Owner wrote. One exception is `complete_form_details` ([below](#for-a-form)). No other Background Job, Scheduled Task, Side Session, or Proposal can read or change a detail.
- `update_profile` and the Night Review leave these details to this tool. The model follows this rule; code does not check it.
- The undo in words brings the earlier value back ([Receipts and undo](receipts-and-undo.md)).

## For a form

`ContactDetails.known(names)` gives the current details of the names and the names that are missing. A [Prepared Form](browser.md#a-form-errand) holds only names. Before a form errand starts, code writes a mark in place of each kept value in its goal. The names are the same as the kinds of personal data of the browser. The [Form Card](browser.md#the-form-card-and-the-send) shows the values, and only the send of a form reads them again, to type them on the host of the card. The model of the browser sees only the names.

The job tool `complete_form_details` keeps a missing detail that a fact of the Profile holds, with the same check as the tool above. For the rest, code asks the Owner one time. When `contact_details` then keeps a detail, code wakes each job that asked. When a detail changes after the card, the tap sends nothing and gives a new card.

## The mask

A value is in no Trace, Journal Entry, or log.

- Before code stores a Trace, a stored request part, or a Journal Entry, it writes `[contact detail]` in place of each kept or ended value. In a Journal Entry it changes only the content fields.
- The mask also finds a value with other spaces or line breaks, in another letter case, or encoded in a URL. It finds a phone number with or with no country code, and one line of a postal address that has a number. It finds a name of one word only in the letter case that the Owner wrote.
- Journal Entries of the Contact Details hold the id and the name of a detail. An undo holds ids only.
- An error of the store holds no value.
- The replay of a Trace with a masked part reports the part as `changed`.
- **Limits.** A Trace from before the value was kept is not changed. It goes with the [Trace retention](conversation-and-turns.md#traces-and-retention). A first name alone is not masked. The Conversation keeps what the Owner and Billy wrote in the chat.

## Forget

- `forget_preview` takes `contactDetailNames`. A picked name takes each value of it, also the ended ones, the Turns that set or read it, and each fact of the Profile that holds one of the values. The preview shows these facts.
- A picked Profile fact takes the Contact Details that came from it.
- The other rules are in [Storage and Forget](storage-and-forget.md).
