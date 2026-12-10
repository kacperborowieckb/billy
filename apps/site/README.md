# Marketing site

The public site for Billy: a static [Astro](https://docs.astro.build/) project ([decision 0026](../../docs/decisions/0026-marketing-site-stack.md)). It builds plain HTML and CSS, one small script, and React islands only where a shadcn component needs them.

```sh
pnpm --filter @repo/site dev      # local server with reload
pnpm --filter @repo/site build    # writes dist/
pnpm --filter @repo/site verify   # astro check, build, and tests
```

## Where things come from

- Colors, type, spacing, radii, sizes, shadows, and motion: `@repo/tokens/tokens.css`. Never write a value by hand; add a token with a usage note instead ([tokens README](../../packages/tokens/README.md)). The tests refuse a hand-written color.
  - One exception, by the owner's decision: the hero headline (`src/components/hero.astro`) is sized `clamp(46px, min(6.6vw, 9.4vh), 88px)` with a 0.98 line height, so it shrinks with the window's height and the valley stays in view on a laptop. Tokens hold fixed lengths, so this one value stays in the component; the wide-screen size is still `display-hero`'s 96px family and face.
- Billy, his outfits, his pixel world, and the pixel icons: `@repo/mascot`, through [src/art.ts](src/art.ts). Pixel art is imported as a file URL, drawn with `.px` (`image-rendering: pixelated`), and never redrawn or recolored.
- Standard controls (Button, Accordion, Sheet, Separator) are shadcn/ui components in `src/components/ui`, added with `pnpm dlx shadcn@4.23.0 add <name>` from this folder. Their colors and radii map to the tokens in `src/styles/ui.css`; never give them raw colors. In `.astro` files, style a link with `buttonVariants()`; `asChild` works only inside React components.
- Bubble and Card follow the iOS app (see "The chat comes from the app"). Billy and the pixel world are ours.

## Layout

- `src/pages`: one file per route (`index.astro`, `404.astro`).
- `src/components`: page sections (`header`, `hero`, `keeps`, `explorer`, `self-host`, `faq`, `footer`) and the drawn pieces (`phone`, the iPhone around the app's chat; `billy`, `cloud`, `mini-world`).
- `src/styles/site.css`: the reset, the content column (`.wrap`), the marketing type classes, day and night scenery, and the shared motion. `src/styles/chat.css`: the drawn iPhone and the chat inside it, drawn after the iOS app (see "The chat comes from the app").
- `src/scripts`: `site.ts` (day and night, the header material, the Product menu) starts the three played conversations: `valley.ts` (the hero), `keeps.ts` ("What Billy keeps") and `explorer.ts` ("See it in the app"). `chat.ts` plays a script in a phone or in the hero's floating thread; `markup.ts` builds a message's set card and buttons, the Brief, Open Loops, the Receipt, a metric tile and the Approval card; `symbols.ts` draws the app's symbols; `stories.ts`, `features.ts` and `soon.ts` hold the conversations; `timing.ts` has the waits.

## The chat comes from the app

The iOS app (`apps/mobile`) is the source of truth for every chat on the site. When the app's chat changes, change the site to match.

- The phone shows the app's chat screen: no header, the glass ... button at the top right, and the Composer (attach, the "Message Billy" field, and the microphone that turns into the send button while you type).
- Sizes are the app's sizes in points (`src/chat/metrics.ts`): the chat is drawn at the app's size and zoomed. A phone sets `--phone-scale` with its `--pw` (about `--pw` / 381px), the hero and "What Billy keeps" set their own zoom.
- Each piece has its app file: Bubble groups and the avatar (`bubble.tsx`, `avatar.tsx`), the time separator (`time-separator.tsx`, "Today 7:30"), the typing bubble (`typing-bubble.tsx`), the set card and its buttons (`set-card.tsx`, `card-button.tsx`), the Approval card (`approval-card.tsx`), and the rich cards from `src/lab` and `src/brief` (Brief, Open Loops, Receipt) and the metric tile (`src/blocks/metric-tile.tsx`).
- The app draws SF Symbols; `symbols.ts` draws the same symbols for the web.

## Motion

Motion follows `.agents/skills/apple-design`, `.agents/skills/emil-design-eng`, and `.agents/skills/review-animations`, with durations and curves from the motion tokens.

- Day and night: the site opens in day. The switch in the header saves the choice (`billy-theme` in local storage, applied before first paint) and plays a circular reveal out of it with the View Transitions API (`duration-theme`). Without that API, or under reduced motion, the theme switches at once. At night the scenery is dimmed with a filter; Billy never is.
- Hero: "Tell Billy." arrives word by word out of a blur, holds a beat, then "He'll do it all." follows; the line and buttons rise after it. Below, the valley's light moves from dawn to day to dusk (`duration-sky`), the sun moves forward along one arc (it sets on the right and rises again on the left, never runs back), Billy changes outfit, a small bubble above him says what he just did, and that time of day's chat floats in the valley beside him, with no phone around it. In each chat Billy writes first.
- Chats (`chat.ts`), as in the app: your message types into the Composer, the send button presses, and the message lands at 60% opacity until it is sent. The thread scrolls up as each message lands (transform only), and Billy's typing bubble fades in (`duration-standard`) with its dots pulsing (`duration-typing`, `easing-float`). A pressed card button scales to 97% (`duration-quick`); then the buttons fold away under a blur and the set card's detail fades out as the outcome fades in, with a check that settles from half size. An Open Loop turns its ring into a check and strikes through, the Brief's decision strip shows its outcome and the new time, and a Receipt opens with its steps arriving out of a blur, a short stagger apart.
- "What Billy keeps": something you only mentioned is filed and comes back when it matters, a new open loop lands on top while the others step down, and an errand ticks off its steps with its bar filling.
- "See it in the app": the list is a vertical tablist (arrow keys move through it); the selected card slides to the picked row and the phone plays that feature.
- Scenery: clouds drift and float, the water flows, the footer's stars twinkle. The hills artwork tiles without a seam.
- Pause: the button at the top right of the valley holds all of its motion (the played day, the water, the birds and the rest) and plays it again.
- Depth on scroll: an element with `.parallax` moves between `--parallax-from` and `--parallax-to` along a view timeline (`--parallax-timeline`). In the hero the sky and far hills lag and the chat leads; in "What Billy keeps" each window rises a little faster than its card. It runs only where scroll-driven animations exist and motion is allowed.
- Living valley: birds flap across the sky, a fish jumps now and then, reeds sway at the water's edge, fireflies come out at dusk, and the raft bobs on the water.
- Water (`water.ts`): a WebGL2 shader draws the hero water from the water artwork, with rows that flow at their own speed, a sun glint under the sun and a wake behind the raft. Without WebGL2, or under reduced motion, the CSS water stays.
- Feedback: buttons and chips scale on press; a primary button's chevron steps forward on hover. Nothing lifts on hover.
- Everything played runs only while its section is on screen and the tab is visible. Under reduced motion nothing moves: each phone and window shows its finished conversation. Without script the same finished pictures are missing, but every heading, line and link is there.

Verification is described in [docs/verification/site.md](../../docs/verification/site.md).
