# 0178: One search returns Notes and Files, and Billy can send an original back

Status: accepted

Date: 2026-12-31

Issue [#1372](https://github.com/kacperborowieckb/billy/issues/1372), of spec [#736](https://github.com/kacperborowieckb/billy/issues/736). The repository owner agreed on the spec on 2026-12-31. Terms follow [CONTEXT.md](../../CONTEXT.md).

It supersedes [0106](0106-file-intake.md) in part, for the search in section 3: Files are also found by the search of Notes. All other rules of 0106 stay, the trust rules of section 4 included. The send of an original (part 5) came with [#1374](https://github.com/kacperborowieckb/billy/issues/1374), and its current rules are in [Files](../areas/conversation-and-turns.md#files).

## Decision

1. **One search.** `notes` op `search` returns the matching Notes and the matching Files. The Files have their own limit, so a File never takes the place of a Note. A run that may not read Files gets only Notes. `files` op `find` stays, for a question about a file by kind or day, and for a Forget.
2. **A File in the result is a pointer.** It has the File id, the name, the kind, the time, the state of the Extract, the caption when it is Owner words, and the numbers of the parts that match. It has no text of the Extract. So a search makes no run `untrusted` because of a File. Only `files` op `read` does, as in 0106.
3. **Better words, not search by meaning.** The model gives several words: synonyms, and the language that the text is likely in. Code also matches other forms of a word, in English and in Polish. It makes the forms from lists of word endings when it searches, so the full text index and its stored data do not change.
4. **Only the search that a model calls changes.** Code that searches Notes for its own work, such as the Night Review, the check before a Reminder, and the facts of a Billy Page, matches exact words as before.
5. **Billy can send an original back.** `files` op `send_original` takes only a File id. Code sends the original as a document to the chat of the Owner where the request came from. It needs no tap, also after a read of a File, because it changes nothing and reaches only the Owner. It exists only in a Turn that answers a message of the Owner, and not in a Side Session, a Background Job, or a Turn after a tap. Billy says that he sent the file only after the Channel accepted it. When the answer of the Channel is lost, the file may be in the chat, so the model learns that the send is not confirmed.

## Reasons

- A person does not remember if something was a message or a file.
- One search does not depend on a model that remembers to look in two places.
- With no File text in the result, an ordinary question does not make later changes wait for a tap.
- The model already knows synonyms and languages.

## Rejected options

- **Only a prompt rule to search both places.** It depends on the model each time.
- **A short piece of the matching text in each result.** An ordinary question would make the run `untrusted`.
- **Search by meaning now.** It is a second index, a cost for each File, and one more store for Forget, before anyone knows that better words are not enough.
- **A tap before an original goes to its own Owner.** It is a tap with no risk behind it.
- **A stemmer in the full text index.** The `porter` tokenizer of SQLite knows only English. An index of Polish stems needs a second copy of the text and a migration.
- **A search for each word that starts the same.** "pet" would find "petrol" and "petition".

## Known limits

- The endings do not cover forms that change the stem ("pies" and "psa", "miesiąc" and "miesięcy", "child" and "children"). The model can give both words.
- The two languages share endings, so "store" also finds "story", and "bill" finds "Billy". A match of all exact words comes first, and an exact word counts more than another form.

## Revisit if

- Real questions still fail because the text uses words that the model did not give. Then look at search by meaning again.
- Wrong forms of words often bring a wrong Note or File to the top.

## Rollback

Deploy the earlier code. It works on the new storage: it still finds a File by a stored caption, but it does not show the caption or store a new one.
