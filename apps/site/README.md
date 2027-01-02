# Marketing site

The public site for Billy: one screen, built as a static [Astro](https://docs.astro.build/) project ([decision 0026](../../docs/decisions/0026-marketing-site-stack.md)). It builds plain HTML and CSS, and one script that plays the conversations and draws the paper and Billy. It uses no UI or animation library.

```sh
pnpm --filter @repo/site dev      # local server with reload
pnpm --filter @repo/site build    # writes dist/
pnpm --filter @repo/site verify   # astro check, build, and tests
```

## The page

One headline, a short list of things that Billy does, and one chat window, on a sheet of paper. A click on a name plays its conversation in the window. Billy, drawn in blue pen, walks on the top edge of the window and acts with the conversation: he thinks while he types, gnaws a log while he makes a card or does the work, and jumps when it is done.

- Only the paper and Billy have the look of the [launch video](../launch-video/README.md). His ink bends with the waves of the paper and misses its small low places. The words and the chat window stay plain, with no handwriting and no dot grid, because the owner tried both and found them too much.
- The paper is quiet. The grey words on it must keep a contrast of 4.5 to 1, also at its darkest place.
- It must stay minimal. The font, the size, and the space show what is important. Do not add sections, cards, or pictures around the chat window.
- The chat must look like a real one. Words type into the composer, a message flies into the thread, and dots become the reply.
- Billy answers with a card when a card is easier than words. He builds each card from the same four general blocks (`blocks.ts`): rows, a choice, facts, and bars. Do not make a block or a drawing for one example: a new need is a new combination.
- The card is the thing that the person uses. A pick changes the words of its button, and one press answers. Nothing is asked two times, and there is no second set of buttons in the chat.
- Billy asks before he spends money or changes a plan. The button says exactly what happens, with the price, and a quiet second answer always exists and gets a reply.
- The visitor can press everything in a card. With no press, the card answers yes by itself. It waits for a short time while a pointer is on it. After the first press, or when the keyboard focus comes to it, it waits for the visitor.
- Each example shows one value of the [vision](../../docs/product/vision.md): he writes first, does the work, remembers, keeps habits going, keeps looking, and shows what you need. The examples show where Billy goes, not only what he can do today. The line under "Get Billy" says where he is available now.

## Layout

- `src/pages`: `index.astro`, `404.astro`, and `privacy.astro`. The privacy page describes the live Instance of the repository owner, and the Google sign-in links to it. Change it in the same PR as a change of what Billy stores, which company gets data, or how Billy uses Google data.
- `src/components`: the list of `examples`, the `pager` that takes its place on a phone, and the `chat-window`.
- `src/window`: `conversations.ts` holds the examples, and is the only file to change for new words. `player.ts` plays them, `thread.ts` puts messages in the chat, `card.ts` is the card that he answers with, `blocks.ts` holds its general blocks, `motion.ts` holds each movement that the chat uses, `performer.ts` moves Billy along the edge, `swipe.ts` turns a swipe into the next example, and `timing.ts` stops the waits of a conversation when another one starts.
- `src/paper`: the page behind everything. `sheet.ts` lays the paper on the page and draws again only the part around Billy, `surface.ts` puts him on the relief of `@repo/pen-paper`, `scene.ts` is the part of the shader for this site, and `scale.ts` holds the size of the paper.
- `src/billy`: `pen-billy.ts` puts the drawn beaver on the page, and `lost.ts` puts him on the 404 page. The drawing itself is `@repo/pen-billy`: `rig.ts` gives each part of him a spring, `acts.ts` holds his poses, `gait.ts` his walk, and `paper-ink.ts` the pen lines and the hatching.
- `src/styles`: `site.css` for all pages, `home.css` for the layout, `chat.css` for the window, and `card.css` for the card.
- `public/billy.png`: the icon, a picture of the same drawing.

## Where things come from

- Colors, type, radii, and durations come from `@repo/tokens/tokens.css`. The tokens with "Marketing site only" in their usage note belong to this page. The tests refuse a hand-written color. The measures of the layout are in the styles of this page.
- The fonts are Newsreader for names and the headline, and Hanken Grotesk for the chat and notes. Fontsource packages hold the files, so the page loads nothing from another site.

## Motion

- Billy jumps up from behind the window when the page opens. The canvas of the paper is below the window, so the window hides what is behind it.
- The paper itself never moves.
- What enters or leaves uses `easing-standard`. What moves between two places uses `easing-move`. The rows of the chat, a message in flight, and a reply that grows share one time and `easing-drawer`, so that they move as one piece. The names that make room for a note use `easing-drawer` too, and a chat that slides back after a swipe uses `easing-standard`.
- A change of content goes through a short blur, so that two states never show one on top of the other. Leaving is faster than entering.
- For movement, animate `transform`, `translate`, `scale`, `opacity`, `filter`, and `clip-path`, and never a size, so that no frame waits for a new layout. A change of state can also change a color or a corner. The names below the chosen one make room for its note with a `transform`.
- One entrance for each container: a card grows and its content comes with it. Never add a second entrance for its parts.
- Each movement starts from the place where the thing is now, so that a person can interrupt it. A swipe follows the finger one to one.
- Hover changes are only for a mouse. Each control that a person can press gets a little smaller under the press.

## Behavior

- On a phone, Billy stands beside the headline. Arrows, or a swipe on the window, go to the next example. The page fits on one screen of 390 by 664 points.
- After a conversation ends, the next one starts by itself. A pointer over the page waits, and the first choice of the visitor stops this. A click on the chosen name plays a finished conversation again.
- Under reduced motion, Billy stands still and each conversation shows its finished state. Nothing moves. New content only fades in.
- Without WebGL 2, the paper is flat, and Billy is the same.
- Without script, the headline, the names, and the links are there, and the window is empty.

## Earlier sites

Three other sites are kept as Git tags, because the owner can still choose one of them. To see one, run `git worktree add --detach <folder> <tag>`, then `pnpm install` and `pnpm --filter @repo/site dev` in that folder.

- `site-planet-world`: the painted planet that turns with the scroll (PR #1090, not merged).
- `site-planet-ghost`: the same planet with the ghost in place of the beaver (PR #1077, not merged).
- `site-river-valley`: the paintings, the phone, and the ghost over the river. It was the last site on `main` before this one.

Verification is described in [docs/verification/site.md](../../docs/verification/site.md).
