# 0167: Four voices and a separate Detail Level

Status: accepted

Date: 2026-12-28

Issue [#1288](https://github.com/kacperborowieckb/billy/issues/1288), part of the spec [#1286](https://github.com/kacperborowieckb/billy/issues/1286). It supersedes these parts of [0068](archive/0068-billy-identity.md): the three Identity Presets, the offer that the model writes, and the rule that brevity is the same wish for every Owner. The current rules are in [Identity and voice](../areas/identity-and-voice.md).

## Decision

1. **Four voices with names that say what the Owner gets**: `friendly` (the default), `professional`, `motivating`, and `witty`. All samples say the same thing. The model does not get the `witty` sample, because in 2 of 4 real runs it repeated that joke word for word. [0170](0170-the-onboarding-is-one-chat.md) also removes the samples from the stored line of a voice change, which the model reads.
2. **`professional` wins over the Brevity Rules about letter case and punctuation.** It writes proper sentences with capitals.
3. **How much Billy says is a setting apart from the voice.** The Detail Level is `brief`, `normal` (the default), or `detailed`. It is an op of the tool `settings` and can be undone. "Too long" and "more detail" about the replies in general change it. They save no style rule.
4. **No level cuts required content**: what an Approval changes, exact times, the source of a recalled Note, and what failed.
5. **Code writes the voice card.** It is one value that a tool sends now and that other code can send later. The model only decides the reply that carries it. Since [0170](0170-the-onboarding-is-one-chat.md), code sends the card of the onboarding, and the model sends it only when the Owner asks for the voices.
6. **The earlier voices move**: `chill` to `friendly`, `sharp` to `professional`, and `cheeky` to `witty`. A migration changes the stored value. Stored calls and undo items keep the earlier key, and code maps it when it reads them.

## Reasons

- Voice and length are different wishes. An Owner can want a professional voice with long answers, or a friendly voice with very short ones.
- The names `chill`, `sharp`, and `cheeky` did not tell a new Owner what they get.
- A card that the model wrote could hold internal words and differ each time.
- A style rule for the length was one of five learned rules, and another rule could replace it. A setting has three clear values and one undo.

## Rejected options

- **The length inside the presets.** It needs a preset for each combination of voice and length.
- **A Detail Level for each kind of message.** It gives the Owner many settings for one wish.
- **The card on the first reply from code alone, with no tool.** The card moves to the end of the setup ([#1291](https://github.com/kacperborowieckb/billy/issues/1291)), so code will send it there. Until then the model chooses the reply, as before.
- **A rewrite of the stored cards and undo items in the migration.** They hold JSON in many tables, and code already maps earlier calls when it reads them.

## Known limits

- An undo of a voice change from before the migration is refused, because the stored value is not as that change left it.
- Only runs with the real model show that a reply follows a voice or a level.

## Rollback

The migration is one way. An earlier version cannot read the new voice keys, so fix forward.

## Revisit if

- Owners often change the Detail Level back and forth for different kinds of messages.
- Replies at `brief` leave out content that a rule requires.
