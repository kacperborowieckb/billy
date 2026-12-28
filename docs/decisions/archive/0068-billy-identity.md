# 0068: The Identity of Billy has three layers

Status: superseded by the [Identity and voice area doc](../../areas/identity-and-voice.md)

Date: 2026-12-01

Partly superseded: [0070](0070-human-texting-voice.md) changes the "Voices" of the Identity Presets and adds Brevity Rules about punctuation. [0076](0076-style-writer.md) changes who writes the Learned Style Rules and when code lets Billy add one. [0167](../0167-four-voices-and-a-separate-detail-level.md) changes the Identity Presets, lets code write the offer of the voices, and lets the Owner choose how much Billy says, so brevity is no longer the same for every Owner.

Spec [#438](https://github.com/kacperborowieckb/billy/issues/438). Issue [#439](https://github.com/kacperborowieckb/billy/issues/439) builds the Core Identity and the Brevity Rules. [#440](https://github.com/kacperborowieckb/billy/issues/440) builds the Identity Preset. [#441](https://github.com/kacperborowieckb/billy/issues/441) builds the Learned Style Rules. It supersedes these rules. All other rules of the named records stay in force.

- [0033](0033-prompt-and-conversation-architecture.md): the system message holds the Core Identity in place of the texting style of the Instance.
- [0062](0062-local-changes-as-actions.md), "Decision", "Undoable calls": a change of the Identity Preset is also undoable.

## Decision

- **Three layers, from fixed to adaptive.**
  1. The **Core Identity** is fixed text in code, the same for every Owner. It names Billy and holds the Brevity Rules.
  2. The **Identity Preset** is an Owner Preference with the values `chill`, `sharp`, and `cheeky`. With no stored value, the preset is `chill`. A preset sets only the voice: warmth, humor, emoji, and opinions. It never sets the length.
  3. A **Learned Style Rule** is a short `style_rule` Profile entry that Billy adds from the words or the behavior of the Owner. The number of these rules has a cap, and Billy adds none in an `untrusted` Turn.
- **Precedence.** The Core Identity wins over the `style_rule` entries of the Owner. These win over the Learned Style Rules. These win over the Identity Preset.
- **Emoji and letter case.** One Brevity Rule mirrors the lowercase and emoji use of the Owner. This rule gives way: when a `style_rule` entry or the voice of the Identity Preset says something about emoji or letter case, Billy follows it. So `sharp` uses no emoji, and a style rule such as "no emoji" works.
- **Place in the request.** The Core Identity is in the system message, which stays the same for all Owners, so its prefix cache stays valid (0033). The text of the active preset is Owner data that changes rarely, so it belongs in the Owner Context Block. Every Turn that writes to the Owner gets the Identity. Auto-review, Compaction, and the Judge get none of it.
- **Brevity is in the prompt only.** The Brevity Rules replace the texting style value of the Behavior Config. Code does not count words and does not retry a long reply. Content that another instruction requires stands above brevity, for example the source and the date of a recalled Note, the local times of a Schedule, and failure text.

## Learned Style Rules

- **Source.** Each Profile entry has the source `owner` or `agent`. A migration adds the column with the default `owner`, so every earlier entry is a rule or a fact of the Owner. The tool `update_profile` takes the source of each entry that it adds. Only a style rule can have the source `agent`.
- **Where code lets Billy add one.** Only a direct `update_profile` call of an Owner message Turn that is not `untrusted`. The gate refuses it in an `untrusted` Turn, before Auto-review and Approval. The tool refuses it in the reply Turn after a tap, and as an action of a Choice. The model gets the reason.
- **Cap.** `maxLearnedStyleRules` of the Behavior Config, first value 5. The rules also count toward `maxProfileCharacters`. At the cap, code refuses the add, and the model removes one Learned Style Rule first.
- **An Owner who states the rule owns it.** An add of the source `owner` with the text of a Learned Style Rule replaces that entry, so it leaves the cap and Billy no longer removes it to make room.
- **Conflicts.** The prompt says that a rule of the source `owner` wins. Code does not detect a conflict.
- **When to add one.** The prompt says it: an explicit correction, a "less of this" about style, or a repeated pattern. One message is not a pattern. The reply says in one short clause what Billy does differently.

## Identity Preset

- **Text.** Each preset is fixed text in code: a title, a voice description, and a one-line sample. The Owner Context Block holds the text of the active preset only.
- **Voices.** `chill`: "Warm, dry humor, rare emoji, mirrors the Owner." `sharp`: "No jokes, no emoji, facts only." `cheeky`: "Opinions, gentle teasing, beaver puns."
- **Tool.** `set_identity_preset` sets the preset. Its Risk Class is `change`. So it is an action of a Choice (0062), and in an `untrusted` Turn it passes Auto-review like each local change. The change is undoable, so an offer of presets shows one button for each preset and no Reject or Details.
- **Sample with each button.** The code line of an action holds the sample. So each button of an offer has a sample that code wrote, also when the model writes none.
- **Reminders.** A Reminder sends fixed text with no model call, so no preset can apply when it is sent. The system prompt tells the model to write that text plain, with no voice of a preset. So a stored Reminder fits the preset that is active at its due time. The reply that confirms a Reminder uses the active preset.
- **Onboarding offer.** The Owner Context Block says that the Owner has not picked an Identity only when no preset is stored, no Proposal with an action of `set_identity_preset` is stored in any state, and the Turn is not a scheduled or proactive run. The system prompt tells the model to offer the three presets with `make_proposal` in a reply where the offer fits. A Proposal that the Owner ignores, rejects, or lets expire stops the offer for good. Code drops the draft of a Proposal whose message was not sent, so that offer does not count. A Proposal of a send that is not confirmed stays and counts, also when the Owner did not get it. A Turn in which the preset was set makes no offer, by a prompt rule, because its Owner Context Block was written before the change.

## Why

- A character that sounds the same in every Turn needs text that the Owner and the agent cannot change.
- Brevity is the same wish for every Owner. A per-Instance value for it gave no use, because no Operator changed it.
- The Owner chooses a voice in one step, and Billy adapts it in small rules that the Owner can read and remove.
- A voice that a mirroring rule can undo is no choice. So the voice and the rules of the Owner decide about emoji and letter case.
- One offer is enough to find the choice. A second offer nags an Owner who did not care, and the Owner can change the preset in words at any time.
- The stored Proposal already shows that Billy offered. A second flag could disagree with it.
- A length check in code would cut or repeat replies that need their length, such as a list. The prompt is tried first.

## Rejected options

- **A soul document that the agent edits** (OpenClaw `SOUL.md`). It can drift over many sessions, and Untrusted Content could change it. A capped list of short rules, with no rule from an `untrusted` Turn, keeps what the agent can change small and visible.
- **One fixed persona with no choice.** The Owner could not choose how Billy sounds.
- **Presets that set the length.** Brevity would then differ between Owners and conflict with the Brevity Rules.
- **A code message that offers the presets.** The offer would arrive apart from the first answer, and code would need a new message kind. The model puts it into a reply with the buttons that exist.
- **A stored flag that says Billy offered.** It repeats what the stored Proposals show.
- **A model call that rewrites a Reminder in the active preset when it is sent.** A Reminder would then need the model, tokens, and a new failure case, and could change what the Owner asked to hear.
- **A word counter, a length cap, or a retry in code.** It is a later decision, only if the prompt is not sufficient.

## Known limits

- The main Conversation does not go back to `owner` after an `untrusted` reply ([0038](0038-conversation-tool-history.md)). So after the first such reply, for example after a forwarded message or a read of a service, Billy adds no more Learned Style Rules in that Conversation. The Owner can still state a rule, which goes through Auto-review. A change of this needs a new decision about what makes a Turn safe for a Learned Style Rule.
- Code cannot tell a rule that the Owner states from a rule that the model words as the Owner's. In a trusted Turn, a model that gives the source `owner` to its own rule passes the cap.
- An Eval Owner is new in each run. The Eval runner stores `chill` for each Owner unless the case tests onboarding, so a case that measures other behavior gets no offer. Those cases then do not show how the offer changes a first reply.
- The model makes the offer. Code cannot force it. Until a Proposal with a preset action exists, each Owner message Turn asks again.
- The plain text of a Reminder is a prompt rule only. A Reminder that was stored before this rule keeps its text, also when it has the voice of an earlier preset.
- A Proposal of a scheduled or proactive run that holds a preset action also stops the offer, also when it offers one preset only.
- No test shows that the real model follows the Brevity Rules, writes in the voice of a preset, makes the offer, or picks the right preset for words such as "be more serious". The Eval Cases and the replies on a deployed Instance show it. A real model run needs the approval of the repository owner ([0037](../0037-agent-merge-and-automations.md)).

## Rollback

No stored format changes with the Core Identity. A version before this record uses the texting style value again.

The Learned Style Rules add the column `source` to `profile_entries`, with a default. A version before them ignores the column and reads every entry as before. It does not remove the column.

The Identity Preset adds the Owner Preference key `identity_preset`. Its migration only widens the check of the keys, and a version without the preset ignores the stored row. That version cannot decode a Journal Entry that names the new key, and it cannot run a stored preset action. A tap on such a Proposal fails and changes no preset. So prefer a fix forward after an Owner has stored a preset.

## Revisit if

- Replies on a deployed Instance are often too long, or drop content that a rule requires.
- Owners who forward messages or use connected services get no Learned Style Rules, and need them.
- An Owner needs a voice that no preset and no style rule gives.
