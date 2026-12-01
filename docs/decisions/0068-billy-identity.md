# 0068: The Identity of Billy has three layers

Status: accepted

Date: 2026-12-01

Spec [#438](https://github.com/kacperborowieckb/billy/issues/438). Issue [#439](https://github.com/kacperborowieckb/billy/issues/439) builds the Core Identity and the Brevity Rules. [#440](https://github.com/kacperborowieckb/billy/issues/440) builds the Identity Preset. [#441](https://github.com/kacperborowieckb/billy/issues/441) builds the Learned Style Rules. This record supersedes one rule of [0033](0033-prompt-and-conversation-architecture.md): the system message holds the Core Identity in place of the texting style of the Instance. All other rules of 0033 stay in force.

## Decision

- **Three layers, from fixed to adaptive.**
  1. The **Core Identity** is fixed text in code, the same for every Owner. It names Billy and holds the Brevity Rules.
  2. The **Identity Preset** is an Owner Preference with the values `chill`, `sharp`, and `cheeky`. With no stored value, the preset is `chill`. A preset sets only the voice: warmth, humor, emoji, and opinions. It never sets the length.
  3. A **Learned Style Rule** is a short `style_rule` Profile entry that Billy adds from the words or the behavior of the Owner. The number of these rules has a cap, and Billy adds none in an `untrusted` Turn.
- **Precedence.** The Core Identity wins over the `style_rule` entries of the Owner. These win over the Learned Style Rules. These win over the Identity Preset.
- **Place in the request.** The Core Identity is in the system message, which stays the same for all Owners, so its prefix cache stays valid (0033). The text of the active preset is Owner data that changes rarely, so it belongs in the Owner Context Block. Every Turn that writes to the Owner gets the Identity. Auto-review, Compaction, and the Judge get none of it.
- **Brevity is in the prompt only.** The Brevity Rules replace the texting style value of the Behavior Config. Code does not count words and does not retry a long reply. Content that another instruction requires stands above brevity, for example the source and the date of a recalled Note, the local times of a Schedule, and failure text.

## Learned Style Rules

- **Source.** Each Profile entry has the source `owner` or `agent`. A migration adds the column with the default `owner`, so every earlier entry is a rule or a fact of the Owner. The tool `update_profile` takes the source of each entry that it adds. Only a style rule can have the source `agent`.
- **Where code lets Billy add one.** Only a direct `update_profile` call of an Owner message Turn that is not `untrusted`. The gate refuses it in an `untrusted` Turn, before Auto-review and Approval. The tool refuses it in the reply Turn after a tap, and as an action of a Choice. The model gets the reason.
- **Cap.** `maxLearnedStyleRules` of the Behavior Config, first value 5. The rules also count toward `maxProfileCharacters`. At the cap, code refuses the add, and the model removes one Learned Style Rule first.
- **An Owner who states the rule owns it.** An add of the source `owner` with the text of a Learned Style Rule replaces that entry, so it leaves the cap and Billy no longer removes it to make room.
- **Conflicts.** The prompt says that a rule of the source `owner` wins. Code does not detect a conflict.
- **When to add one.** The prompt says it: an explicit correction, a "less of this" about style, or a repeated pattern. One message is not a pattern. The reply says in one short clause what Billy does differently.

## Why

- A character that sounds the same in every Turn needs text that the Owner and the agent cannot change.
- Brevity is the same wish for every Owner. A per-Instance value for it gave no use, because no Operator changed it.
- The Owner chooses a voice in one step, and Billy adapts it in small rules that the Owner can read and remove.
- A length check in code would cut or repeat replies that need their length, such as a list. The prompt is tried first.

## Rejected options

- **A soul document that the agent edits** (OpenClaw `SOUL.md`). It can drift over many sessions, and Untrusted Content could change it. A capped list of short rules, with no rule from an `untrusted` Turn, keeps what the agent can change small and visible.
- **One fixed persona with no choice.** The Owner could not choose how Billy sounds.
- **Presets that set the length.** Brevity would then differ between Owners and conflict with the Brevity Rules.
- **A word counter, a length cap, or a retry in code.** It is a later decision, only if the prompt is not sufficient.

## Known limits

- The main Conversation does not go back to `owner` after an `untrusted` reply ([0038](0038-conversation-tool-history.md)). So after the first such reply, for example after a forwarded message or a read of a service, Billy adds no more Learned Style Rules in that Conversation. The Owner can still state a rule, which goes through Auto-review. A change of this needs a new decision about what makes a Turn safe for a Learned Style Rule.
- Code cannot tell a rule that the Owner states from a rule that the model words as the Owner's. In a trusted Turn, a model that gives the source `owner` to its own rule passes the cap.

- The voice `sharp` uses no emoji, and a Brevity Rule mirrors the lowercase and emoji use of the Owner. By the precedence, the Brevity Rule wins. [#440](https://github.com/kacperborowieckb/billy/issues/440) must settle this when it writes the voices. The same holds for a style rule such as "no emoji".
- No test shows that the real model follows the Brevity Rules. The Eval Cases and the replies on a deployed Instance show it. A real model run needs the approval of the repository owner ([0037](0037-agent-merge-and-automations.md)).

## Rollback

No stored format changes with the Core Identity. A version before this record uses the texting style value again.

The Learned Style Rules add the column `source` to `profile_entries`, with a default. A version before them ignores the column and reads every entry as before. It does not remove the column.

## Revisit if

- Replies on a deployed Instance are often too long, or drop content that a rule requires.
- Owners who forward messages or use connected services get no Learned Style Rules, and need them.
- An Owner needs a voice that no preset and no style rule gives.
