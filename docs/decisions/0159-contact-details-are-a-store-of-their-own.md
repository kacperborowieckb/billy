# 0159: Contact Details are a store of their own

Status: accepted

Date: 2026-12-26

Issue [#1257](https://github.com/kacperborowieckb/billy/issues/1257), part of spec [#1253](https://github.com/kacperborowieckb/billy/issues/1253). The repository owner approved the scope of the spec. The marks "(chosen in this record)" show choices of this record. Terms follow [CONTEXT.md](../../CONTEXT.md). The current rules are in [Contact Details](../areas/contact-details.md).

## Context

Billy will fill public forms for the Owner. A form needs the exact name, email address, phone number, or postal address. The Profile holds facts in free words, and each model request has the whole Profile.

## Decision

1. **A store of its own** with four names and exact values: full name, email address, phone number, and postal address. Other personal values are not kept.
2. **The names are the interface.** A Prepared Form holds names. Only the code that sends a form reads the values.
3. **A value comes from the words of the Owner, or from a fact of the Profile that the call names.** Code checks that the text holds the value with the same characters; only the letter case can differ. It refuses a phone number or an email address that goes on in the text, because that value is cut short. For a full name and a postal address, code cannot know where the value ends, so the model can still keep a part of one. A forward, a page, a mail, or a File cannot set one.
4. **A value from the Profile never replaces a kept one** (chosen in this record).
5. **An ended value stays until a Forget** (chosen in this record). The undo needs it, and the mask must still find it.
6. **Code masks the values when it writes a Trace or a Journal Entry** (chosen in this record). It does not ask the model to leave them out.
7. **The tool works only in the chat with the Owner** (chosen in this record), and no Proposal can offer it.
8. **A Forget of a detail also takes the Profile facts that hold its value** (chosen in this record). Else Billy could fill it again from the Profile.

## Why

- Profile text goes into each model request. A phone number does not have to.
- A form needs one exact value, not a sentence that can change with the model.
- One list of names lets the browser ask for a detail and never see it.
- The value is in the message of the Owner and in the reply of Billy. So the tool alone cannot keep it out of a Trace. The two places that write a Trace and a Journal Entry can.

## Consequences

- Each write of a Trace or a Journal Entry reads the few rows of the store.
- A name or a postal address can be stored without its last words, and code does not see it. The Owner sees it when they ask for the value.
- A Trace that holds a value cannot be replayed to the exact request.
- After a reset between the plan and the send of a reply, the Conversation can hold the masked text of that reply.
- A Trace from before the value was kept stays as it is until its retention ends.
- A name of one word is masked only in its own letter case, so a common word can stay or go.

## Considered options

- **Facts of the Profile.** They have no exact value, and each model request would hold them.
- **A question for each form.** The Owner would type the same number again and again.
- **Encrypt the values.** The key would be in the same Worker, and the leak to prevent is into Traces and requests, not into the storage.
- **Mask only the input and the result of the tool.** The same value is in the words of the Owner next to them.

## Review when

- A form often needs a detail that is not one of the four.
- An Owner needs two values of one name, for example a home and a work address.
- A Trace is found with a value.
