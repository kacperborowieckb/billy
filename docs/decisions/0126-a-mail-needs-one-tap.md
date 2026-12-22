# 0126: A mail always needs a tap, and one tap is enough

Status: accepted

Date: 2026-12-21

Issue [#1061](https://github.com/kacperborowieckb/billy/issues/1061), part 3 of spec [#1058](https://github.com/kacperborowieckb/billy/issues/1058). The repository owner approved the spec. A rule that the spec does not decide has the mark "chosen in this record". Terms follow [CONTEXT.md](../../CONTEXT.md). The current rules are in [MCP Connections](../areas/mcp-connections.md#the-card-of-a-mail) and [Proposals](../areas/proposals.md#a-card-that-code-writes).

It supersedes one line of [0113](0113-standing-permission-over-typed-effects.md): Gmail send as a proof tool of Grants stays unbuilt.

## Decision

**A mail always needs a tap, and one tap is enough.** A sent mail cannot be taken back, and two questions for one mail teach the Owner to tap without reading.

1. **The card is the mail.** Code writes the card with the exact recipients, the subject, and the full text, and freezes the call that sends the same values. One value differs: Gmail writes the subject of a forward itself, and the card says so. When code cannot show them exactly, there is no card.
2. **One tap.** Send also answers the confirm question of Google with "allow once". Billy never picks "always allow".
3. **No Grant.** A tool with a mail card cannot declare Grant bounds.
4. **No other way out.** The send runs only with the tap on its card, in each run and for each caller.
5. **"Sent" only when the service confirms it.** Each other result is failed or not confirmed, and code never sends again by itself.
6. **No service has a name in the gate** ([0103](0103-no-tool-exceptions-in-the-gate.md)). The Reviewed Profile declares `mailCard`, and the rule holds for each tool that has it.

### Rules chosen in this record

- **The card is a Choice Proposal that code drafts.** It uses the stored form, the buttons, and the exactly-once run that exist. `make_proposal` cannot hold a mail, because its lines are short forms and the model writes the names of its buttons.
- **A reply goes out through the send tool** with the id of the original mail. The reply tool of Gmail picks the recipients and the subject itself, so a frozen reply call does not hold what the card shows.
- **Code words after the tap.** A model could say "sent" for a mail that is not confirmed.
- **Plain text only.** A card cannot show the target of a link in HTML. So a draft with formatting gets no card, also when the Owner made it in Gmail. Changed on 2026-12-22, after the first real use ([#1066](https://github.com/kacperborowieckb/billy/issues/1066)): Gmail saves a draft again as HTML when the Owner only opens it. HTML that holds nothing but lines of the shown text is plain text. When Gmail refuses the exact read of a draft, code cannot see an attachment or another part. The card says so, and says that such a part goes with the mail. With no text to show, there is no card.
- **The second read of a draft comes right before the send.** The mail service has no send with a condition, so a change in the short time between the read and the send is not seen.
- **Characters that the Owner cannot see give no card**, except the joiners that emoji and some scripts need.

## Rejected options

- **Drafts only.** The last step stays with the Owner.
- **"Always allow" now.** No use yet shows the right bounds.
- **An Approve button on the usual Approval line.** The line is a summary with a size limit, and the card must show the full mail.
- **A mail as an action of `make_proposal`.** One tap could then hide a mail between other actions.

## Revisit if

- The Owner sends the same kind of mail to the same person many times and asks for a standing permission.
- [#1066](https://github.com/kacperborowieckb/billy/issues/1066) shows that Gmail does not keep the thread of a reply that goes out through the send tool.

## Rollback

Set the kind of `send_message`, `reply`, `forward`, and `create_draft` to `blocked` in the profile, or deploy the version before. Before a deploy of the version before, let the open mail cards expire: that version does not know `cardText`, and would show a card as its action lines.
