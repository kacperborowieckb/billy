# 0175: A try runs no tool

Status: accepted

Date: 2026-12-29

Issue [#1339](https://github.com/kacperborowieckb/billy/issues/1339), of spec [#1333](https://github.com/kacperborowieckb/billy/issues/1333). The repository owner agreed on the spec. The mark **(chosen in this record)** shows a rule that the spec does not say. Terms follow [CONTEXT.md](../../CONTEXT.md). The current rules are in [Conversation and Turns](../areas/conversation-and-turns.md#billy-lab).

It supersedes rule 6 of [0173](0173-the-operator-reads-the-content-of-their-own-runs-in-billy-lab.md): a kept Moment is on disk.

Before this record, the only way to see what a changed prompt or tool does was a deploy and a real chat.

## Decision

1. **A try sends the request of a Moment again, as sent and with a Variant, and runs no tool.** The run ends at the first tool call that is not `load_tools`, and shows its input. So a try changes nothing and sends nothing, also when the model picks a tool that would.
2. **`load_tools` gives the definition of the tool, with the change of the Variant.** It only reads definitions. The model then goes on, as in a real run.
3. **A try talks to the model and to nothing else.** It runs in a program on the machine of the Operator, with the model code of the checkout. It never asks the Instance, and records no Usage there.
4. **Code shows the number of runs, the highest number of model calls, and the estimated highest cost before the start.** The server makes the plan and starts only a plan that it gave, one time. A stop starts no more runs, and the runs that already started end.
5. **A run makes at most three model calls, with no second try of a failed call** (chosen in this record). Without a limit, a model that loads tools again and again has no highest cost.
6. **The fake model is the default** (chosen in this record). Only `lab --real-model` uses the real model, with the gateway address and the token from the environment or the local dev variables. The page never gets the token.
7. **A kept Moment is a file outside the repository** (chosen in this record), in the data folder of the user, which only that user can read. The folder has a Git ignore file too, in case somebody puts it in a repository. This is the only content that the Lab writes to disk, and only when the Operator keeps a Moment.
8. **A part of the Moment that is not the exact sent one shows as a warning before the start.**

## Reasons

- The Operator changes prompts often. A try must be safe from any Moment, also from one that sends mail.
- The repository is public, and a Moment is a real chat.

## Rejected options

- **Run the tools that only read.** They need the Instance, read the state of now and not of the Moment, and can cost money.
- **Give the stored result to a tool call.** The Variant can give a different input, so the stored result can be wrong.
- **Try on the Worker.** It needs a deploy for each change, and puts a second paid path in production.
- **Keep Moments in the repository, with an ignore rule.** One forced add publishes a chat.

## Known limits

- A try shows only what the model does first. It does not show what the model does after a tool result.
- The estimate of the input tokens is one token for three bytes. The real cost shows after the try.
- A Moment does not hold the output limit of a Compaction, or the images and pages that a request shows only one time. A try of these kinds can differ from the real request.
- A Forget does not reach a kept Moment. The Operator deletes it in the Lab.
- A try with the real model works only on the model path `ai-gateway`.

## Review when

- The Operator needs to see more than the first tool call.

## Rollback

Remove the view Try and its routes. Delete the folder of the kept Moments.
