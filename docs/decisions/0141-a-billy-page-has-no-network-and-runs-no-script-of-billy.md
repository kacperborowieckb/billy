# 0141: A Billy Page has no network, opens only links from its data, and runs no script of its layout

Status: accepted

Date: 2026-12-24

Issue [#1164](https://github.com/kacperborowieckb/billy/issues/1164), part 1 of spec [#1160](https://github.com/kacperborowieckb/billy/issues/1160). The repository owner decided on 2026-12-24 that a page has no network, opens only links from its data, and cannot act. A rule with the mark "chosen in this record" comes from the work on #1164. Terms follow [CONTEXT.md](../../CONTEXT.md).

## Decision

1. **A page has no network.** The page body has a content security policy that permits only its own renderer script, inline styles, and `data:` pictures and fonts. The policy is in the body document, so it also holds when code draws a copy.
2. **A live page runs in a sandboxed frame** with an origin of its own. It cannot read the document around it, its storage, or its login data. The document around it permits no other address in the frame, so the page cannot navigate away.
3. **A page opens only a link that is in its data, and only when the Owner taps it.** The page asks the code around it. That code checks the link against the data again.
4. **A page cannot act.** Sort, filter, and tabs change only what the page shows, and store nothing.
5. **The script of a layout does not run** (chosen in this record). The renderer script is the only script, and the policy names it by its hash. Movement on the page comes from the kit and from CSS.

## Reasons

- A page can hold text of strangers next to private data. An address can carry private text, so one request is enough to lose it.
- A content security policy does not stop each way out for a script. In Chrome, WebRTC can send data past it. With no script of the layout, these ways do not exist.
- Values come only from sources. A script in the layout could compute a number that no source gave.

## Rejected options

- **Scripts of Billy in the sandbox.** They give more freedom, and they open the ways above. To permit them later, add their hashes to the policy and prove each way out again.
- **Only a filter that removes dangerous markup.** One form that the filter does not know is a leak. So the policy is the block, and the renderer removes only the elements that a policy does not fully stop: `script`, `link`, `meta`, `base`, frames, `object`, and `embed`. For example, Chrome connects to the `https` host of a frame before the policy stops the frame, and the host name can carry private text. The renderer also takes the address out of each link and removes an animation that sets one, because no policy stops a tap on a link in a copy. It removes forms and image names, because such a name can take the place of a part of the document.
- **Buttons that act.** They can come later through the Call Runner, with no change of the page format.

## Known limits

- The automatic tests prove the block in Chrome. The bench also ran on WebKit, the engine of the iOS web view, one time by hand in [#1167](https://github.com/kacperborowieckb/billy/issues/1167). A real iPhone needs its own proof in [#1173](https://github.com/kacperborowieckb/billy/issues/1173). In the real Browser Run, the hostile page reached nothing as a PDF and as a picture, one time by hand in [#1170](https://github.com/kacperborowieckb/billy/issues/1170).
- A picture must be in the values as `data:`, so a page with many large pictures is a large document.

## Revisit if

- A form that Owners ask for needs a script.
- A browser that shows pages does not follow the policy.
