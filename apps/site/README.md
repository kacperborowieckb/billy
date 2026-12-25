# Marketing site

The public site for Billy: one screen, built as a static [Astro](https://docs.astro.build/) project ([decision 0026](../../docs/decisions/0026-marketing-site-stack.md)). It builds plain HTML and CSS, and one script that plays the conversations and moves Billy. It uses no UI or animation library.

```sh
pnpm --filter @repo/site dev      # local server with reload
pnpm --filter @repo/site build    # writes dist/
pnpm --filter @repo/site verify   # astro check, build, and tests
```

## The page

One headline, a short list of things that Billy does, and one chat window. A click on a name plays its conversation in the window. Billy, drawn in blue pen, walks on the top edge of the window and acts with the conversation: he thinks while he types, gnaws a log while he works on a page, and jumps when it is done.

- It must stay minimal. The font, the size, and the space show what is important. Do not add sections, cards, or pictures.
- The chat must look like a real one. Words type into the composer, a message flies into the thread, and dots become the reply.
- When Billy works on a web page, a page card shows his pointer that picks rows and presses the button. The person never sees a form to fill in.
- Billy asks before he spends money. The answer of the person is in the chat before the button is pressed.
- The examples show where Billy goes, not only what he can do today. The line under "Get Billy" says where he is available now.

## Layout

- `src/pages`: `index.astro` and `404.astro`.
- `src/components`: the list of `examples`, the `pager` that takes its place on a phone, and the `chat-window`.
- `src/window`: `conversations.ts` holds the examples, and is the only file to change for new words. `player.ts` plays them, `thread.ts` puts messages in the chat, `page-card.ts` is the web page, `performer.ts` moves Billy along the edge, `swipe.ts` turns a swipe into the next example, and `timing.ts` stops the waits of a conversation when another one starts.
- `src/billy`: the drawn beaver. `pen-billy.ts` puts him on a canvas, `rig.ts` gives each part of him a spring, `acts.ts` holds his poses, `gait.ts` his walk, and `paper-ink.ts` the pen lines and the hatching.
- `src/styles`: `site.css` for both pages, `home.css` for the layout, and `chat.css` for the window.
- `public/billy.png`: the icon, a picture of the same drawing.

## Where things come from

- Colors, type, radii, and durations come from `@repo/tokens/tokens.css`. The tokens with "Marketing site only" in their usage note belong to this page. The tests refuse a hand-written color. The measures of the layout are in the styles of this page.
- The fonts are Newsreader for names and the headline, and Hanken Grotesk for the chat and notes. Fontsource packages hold the files, so the page loads nothing from another site.

## Behavior

- On a phone, Billy stands beside the headline. Arrows, or a swipe on the window, go to the next example. The page fits on one screen of 390 by 664 points.
- After a conversation ends, the next one starts by itself. A pointer over the page waits, and the first choice of the visitor stops this.
- Under reduced motion, Billy stands still and each conversation shows its finished state at once.
- Without script, the headline, the names, and the links are there, and the window is empty.

## Earlier sites

Three other sites are kept as Git tags, because the owner can still choose one of them. To see one, run `git worktree add --detach <folder> <tag>`, then `pnpm install` and `pnpm --filter @repo/site dev` in that folder.

- `site-planet-world`: the painted planet that turns with the scroll (PR #1090, not merged).
- `site-planet-ghost`: the same planet with the ghost in place of the beaver (PR #1077, not merged).
- `site-river-valley`: the paintings, the phone, and the ghost over the river. It was the last site on `main` before this one.

Verification is described in [docs/verification/site.md](../../docs/verification/site.md).
