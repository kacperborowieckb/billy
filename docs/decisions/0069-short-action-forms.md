# 0069: An action of make_proposal has a short input form

Status: accepted

Date: 2026-12-01

The repository owner asked to make the tool definitions smaller on 2026-12-01 and approved the real model runs. This record supersedes these rules. All other rules of the named records stay in force.

- [0058](0058-choice-proposals.md), "Schema of an action": `actions.items` is an `anyOf` with the input schema of each action tool.
- [0062](0062-local-changes-as-actions.md), "Schema of an action": code derives that schema from the input schema of each tool and removes the array size keywords.

## Decision

- **Schema of an action.** `actions.items` is one object with `tool`, a string `enum` of the action tools, and `input`, an object. The schema uses no `anyOf`, `oneOf`, `$ref`, or array size keyword.
- **Forms.** The description of `input` holds two lines for each action tool: its name with the first sentence of its description, and its form, for example `{noteId: string, reason: "done" | "dropped" | "replaced"}`. Code derives each form from the input schema of the tool, so a new tool needs no second list. A string with a fixed form names it with the `title` of its schema, for example `string as HH:mm`.
- **Checks.** Code decodes each action with its tool, as before. It also refuses an input with a field that the form does not have, so a misspelled optional field never becomes a button that does less than its name says.
- **Refusals.** The reason of a wrong input names the tool, the wrong, missing, or unknown field, and repeats the form. Code redacts the Operator secrets in it and cuts the field text at 500 characters.

## Why

The `anyOf` copied 13 input schemas into one tool. By characters divided by 4, `make_proposal` was about 4,700 of the 11,900 tokens of the tool definitions of an Owner message Turn, and most of the definitions of a Scheduled Task Turn. [0033](0033-prompt-and-conversation-architecture.md) says to act above 8,000 tokens.

| Tool definitions, estimated tokens | Before | After |
| ---------------------------------- | ------ | ----- |
| `make_proposal`                    | 4,690  | 1,500 |
| Owner message Turn                 | 11,880 | 8,740 |
| Scheduled Task Turn                | 5,860  | 2,660 |
| Proactive Turn                     | 7,460  | 4,290 |

## Rejected options

- **Offer fewer actions.** Billy could offer fewer buttons. This record keeps each action.
- **Form lines with no first sentence.** A Side Session does not have most of the direct tools, so the sentence is its only text about what such an action does.
- **Load the schema of an action on demand.** It adds a model step to each offer and a new tool.
- **Join tools.** It saves less than this change and changes the permissions of a tool set.

## Known limits

- The provider schema no longer holds the shape of an input, so the model can send more wrong inputs. A refused offer costs one model step.
- A form does not hold the descriptions of the fields. A Side Session does not see them for a tool that it does not have.
- The first sentence of a tool description is now also part of `make_proposal`.

## Rollback

No stored format changes. A version before this record decodes each stored action in the same way.

## Revisit if

- The real model Eval cases `proposal-*` pass less often than before this record.
- The Operator metrics or Traces show refused actions in normal use.
- The provider offers strict schemas or tool search for this model.
