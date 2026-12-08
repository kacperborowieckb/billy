# Decision records

Each record has its own number and one line in this list, in number order. `pnpm verify` checks both.

To add a record, take the next free number and add its line to the list. A merge conflict in the list can mean that another branch took that number first. Update your branch. If the number is taken, give your record the next free number and change its heading, file name, line, and links. [0044](0044-decision-record-index.md) gives the reason.

A record gives the reason for a choice. The current rules of an area are in [docs/areas](../areas/README.md). When an area doc takes the rules of a record, the record moves to [archive](archive/) with the status `superseded`, and its line leaves this list. Its number stays taken: a new record takes the next number after the highest live or archived number.

- [0001: Repository foundation](0001-repository-foundation.md)
- [0003: Runtime and model stack](0003-runtime-and-model-stack.md)
- [0004: Owners and Channels](0004-owners-and-channels.md)
- [0005: Model transport and billing](0005-model-transport-and-billing.md)
- [0006: Directory store](0006-directory-store.md)
- [0007: Typed queries and migrations](0007-typed-queries-and-migrations.md)
- [0008: Workers Paid plan](0008-workers-paid-plan.md)
- [0009: Agent loop and client boundaries](0009-agent-loop-and-client-boundaries.md)
- [0010: Full-text search of Notes](0010-full-text-search-of-notes.md)
- [0011: Eval runner](0011-eval-runner.md)
- [0012: Owners and judge evidence in the Eval](0012-eval-owners-and-judge-evidence.md)
- [0026: Astro for the marketing site](0026-marketing-site-stack.md)
- [0037: Agent merge, ship loop, and scheduled agents](0037-agent-merge-and-automations.md)
- [0043: Expo for the mobile app and its widgets and Live Activities](0043-mobile-app-stack.md)
- [0044: An index of decision records stops number collisions](0044-decision-record-index.md)
- [0082: Each model route has a format, and a Claude route uses the Anthropic format](0082-model-route-format.md)
- [0084: Usage records the cost of a model call, and background Budgets count cost](0084-model-call-cost-and-cost-budgets.md)
- [0085: A Turn has a time limit, with its own failure kind](0085-turn-time-limit.md)
- [0086: A call to a Connection has a Short line for the Owner](0086-short-lines.md)
- [0087: A Batch is one Approval for the waiting calls of one run](0087-batch-one-approval-for-the-waiting-calls-of-one-run.md)
- [0088: A set of offered changes comes with one button](0088-offer-a-set-of-changes-with-one-button.md)
- [0089: Forget has one contract, and every store is in a storage manifest](0089-forget-contract-and-storage-manifest.md)
- [0090: Each Owner has a daily and a monthly cost limit that covers all Turns](0090-owner-cost-limit.md)
- [0091: forget_preview stays in the tool set of the main Conversation and refuses by itself](0091-forget-preview-stays-in-the-tool-set.md)
- [0092: The mobile app is a second Channel next to Telegram for the same Owner](0092-mobile-channel.md)
- [0093: A bounded read does not make its Connection a Source Connection](0093-bounded-read-adds-no-source.md)
- [0094: Routines, Trackers, and coaching for repeated personal work](0094-routines-trackers-and-coaching.md)
- [0095: A Routine change in the Owner's own words runs with no card, also after untrusted history](0095-routine-changes-in-the-owners-own-words.md)
- [0096: A Reviewed Profile can mark a plain string argument as a date or a time](0096-reviewed-profile-marks-time-arguments.md)
- [0097: The Owner can answer an Approval card in any paired Channel](0097-answer-a-card-in-any-channel.md)
- [0098: A Receipt line of an undoable change has an Undo button](0098-undo-button-on-receipt-lines.md)
- [0099: The Owner can choose the lines of a Batch](0099-choose-lines-of-a-batch.md)
- [0100: Code sends one reminder before a card expires, and the Brief names every expired card](0100-reminder-before-a-card-expires.md)
- [0101: One call class says what a call does](0101-one-call-class.md)
- [0102: The gate decides from the value source, not from the Trust Level](0102-gate-decides-by-value-source.md)
- [0103: The gate has no rule for one tool](0103-no-tool-exceptions-in-the-gate.md)
