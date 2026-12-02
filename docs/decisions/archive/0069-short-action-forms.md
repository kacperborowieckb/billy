# 0069: An action of make_proposal has a short input form

Status: superseded by [0083](../0083-proposals-and-choices.md)

Date: 2026-12-01

The repository owner asked to make the tool definitions smaller on 2026-12-01 and approved the real model runs. This record supersedes these rules. All other rules of the named records stay in force.

- [0058](0058-choice-proposals.md), "Schema of an action": `actions.items` is an `anyOf` with the input schema of each action tool.
- [0062](0062-local-changes-as-actions.md), "Schema of an action": code derives that schema from the input schema of each tool and removes the array size keywords.

## Decision

- **Schema of an action.** `actions.items` is one object with `tool`, a string `enum` of the action tools, and `input`, an object. The schema uses no `anyOf`, `oneOf`, `$ref`, or array size keyword.
- **Forms.** The description of `input` holds two lines for each action tool: its name with the first sentence of its description, and its form, for example `{noteId: string, reason: "done" | "dropped" | "replaced"}`. Code derives each form from the input schema of the tool, so a new tool needs no second list. A string with a fixed form names it with the `title` of its schema, for example `string as HH:mm`.
- **A rule that the forms cannot show.** The description of `make_proposal` says that `capture_note` can be an action only in a Turn that answers a message of the Owner.
- **Checks.** Code decodes each action with its tool, as before. It also refuses an input with a field that the form does not have, so a misspelled optional field never becomes a button that does less than its name says.
- **Refusals.** The reason of a wrong input names the tool, the wrong, missing, or unknown field, and repeats the form. Code redacts the Operator secrets in it and cuts the field text at 500 characters.

## Why

The `anyOf` copied 13 input schemas into one tool. By characters divided by 4, `make_proposal` was about 4,700 of the 11,900 tokens of the tool definitions of an Owner message Turn, and most of the definitions of a Scheduled Task Turn. [0033](../0033-prompt-and-conversation-architecture.md) says to act above 8,000 tokens.

| Tool definitions, estimated tokens | Before | After |
| ---------------------------------- | ------ | ----- |
| `make_proposal`                    | 4,690  | 1,520 |
| Owner message Turn                 | 11,880 | 8,760 |
| Scheduled Task Turn                | 5,860  | 2,690 |
| Proactive Turn                     | 7,460  | 4,310 |

## Real model result

On 2026-12-01, with the approval of the repository owner, the Eval cases ran with `@cf/deepseek-ai/deepseek-v4.1-flash-1017` and thinking `high`. A run passes here when each code check passes. A reply that the judge reads does not count. Runs with a model error do not count.

| Cases | Before | After |
| --- | --- | --- |
| 11 `proposal-*` cases, 10 runs each | 80 of 109 | 81 of 110 |
| 5 `schedule-*` cases, 10 runs each | 50 of 50 | 50 of 50 |
| `proposal-offer-in-chat`, 30 runs | 12 of 30 | 11 of 30 |
| `proposal-scheduled-new-due-date`, 30 runs | 24 of 30 | 25 of 30 |
| Refused or invalid `make_proposal` calls in the `proposal-*` runs of 10 | 1 of 85 | 0 of 81 |

The first run of the forms had no rule for `capture_note`. The model added it to the offer of a Scheduled Task in 4 of 10 runs of `proposal-scheduled-weekly`, and code refused those 4 offers. With the rule, that case passed 10 of 10. The `schedule-*` runs used the forms with no rule.

## Rejected options

- **Offer fewer actions.** Billy could offer fewer buttons. This record keeps each action.
- **Form lines with no first sentence.** A Side Session does not have most of the direct tools, so the sentence is its only text about what such an action does.
- **Load the schema of an action on demand.** It adds a model step to each offer and a new tool.
- **Join tools.** It saves less than this change and changes the permissions of a tool set.

## Known limits

- The provider schema no longer holds the shape of an input, so the model can send more wrong inputs. A refused offer costs one model step.
- A form does not hold the descriptions of the fields. A Side Session does not see them for a tool that it does not have.
- The first sentence of a tool description is now also part of `make_proposal`.
- The Eval ran on `26fd31c` with this change, before the Identity changes of [0068](../0068-billy-identity.md) and later.
- The cases do not offer the actions of the Profile, a new Note, the time zone, the Budget, a mute, a disconnect, or a connected service. The scripted tests cover each of them.

## Rollback

No stored format changes. A version before this record decodes each stored action in the same way.

## Revisit if

- The real model Eval cases `proposal-*` pass less often than before this record.
- The Operator metrics or Traces show refused actions in normal use.
- The provider offers strict schemas or tool search for this model.
