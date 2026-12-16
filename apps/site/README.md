# Marketing site

The public site for Billy: a static [Astro](https://docs.astro.build/) project ([decision 0026](../../docs/decisions/0026-marketing-site-stack.md)). It builds plain HTML and CSS, one small script, and React islands only where a shadcn component needs them.

```sh
pnpm --filter @repo/site dev      # local server with reload
pnpm --filter @repo/site build    # writes dist/
pnpm --filter @repo/site verify   # astro check, build, and tests
```

## Where things come from

- Colors, type, spacing, radii, sizes, shadows, and motion: `@repo/tokens/tokens.css`. Never write a value by hand; add a token with a usage note instead ([tokens README](../../packages/tokens/README.md)). The tests refuse a hand-written color.
  - One exception, by the owner's decision: the hero headline (`src/components/hero.astro`) is sized `clamp(46px, min(6.6vw, 9.4vh), 88px)` with a 0.98 line height, so it shrinks with the window's height and the river stays in view on a laptop. Tokens hold fixed lengths, so this one value stays in the component; the wide-screen size is still `display-hero`'s 96px family and face.
- The site uses [River Wisp](art/wisp.svg) for Billy. The header, footer, and chat share the SVG through [wisp.ts](src/wisp.ts). Only task completion shows the star. The eyes change shape in place.
- The pixel icons and outfits: `@repo/mascot`, through [src/art.ts](src/art.ts). Pixel art is imported as a file URL, drawn with `.px` (`image-rendering: pixelated`), and never redrawn or recolored.
- Standard controls (Button, Accordion, Sheet, Separator) are shadcn/ui components in `src/components/ui`, added with `pnpm dlx shadcn@4.23.0 add <name>` from this folder. Their colors and radii map to the tokens in `src/styles/ui.css`; never give them raw colors. In `.astro` files, style a link with `buttonVariants()`; `asChild` works only inside React components.
- Bubble and Card follow the iOS app (see "The chat comes from the app"). Billy and the pixel world are ours.

## Layout

- `src/pages`: one file per route (`index.astro`, `404.astro`).
- `src/components`: page sections (`header`, `hero`, `keeps`, `explorer`, `self-host`, `faq`, `footer`) and `phone`, the iPhone around the app’s chat.
- `src/styles/site.css`: the reset, the content column (`.wrap`), the marketing type classes, landscape illustrations, and the shared motion. `src/styles/chat.css`: the drawn iPhone and the chat inside it, drawn after the iOS app (see "The chat comes from the app").
- `src/scripts`: `site.ts` (the header backdrop) starts the three played conversations: `hero.ts` (the hero), `keeps.ts` ("What Billy keeps") and `explorer.ts` ("See it in the app"). `chat.ts` plays a script in a phone; `markup.ts` builds a message's set card and buttons, the Brief, Open Loops, the Receipt, a metric tile and the Approval card; `symbols.ts` draws the app's symbols; `stories.ts`, `features.ts` and `soon.ts` hold the conversations; `timing.ts` has the waits.

## The chat comes from the app

The iOS app (`apps/mobile`) is the source of truth for every chat on the site. When the app's chat changes, change the site to match.

- The phone shows the app's chat screen: no header, the glass ... button at the top right, and the Composer (attach, the "Message Billy" field, and the microphone that turns into the send button while you type).
- Sizes are the app's sizes in points (`src/chat/metrics.ts`): the chat is drawn at the app's size and zoomed. A phone sets `--phone-scale` with its `--pw` (about `--pw` / 381px), "What Billy keeps" sets its own zoom.
- Each piece has its app file: Bubble groups and the avatar (`bubble.tsx`, `avatar.tsx`), the time separator (`time-separator.tsx`, "Today 7:30"), the typing bubble (`typing-bubble.tsx`), the set card and its buttons (`set-card.tsx`, `card-button.tsx`), the Approval card (`approval-card.tsx`), and the rich cards from `src/lab` and `src/brief` (Brief, Open Loops, Receipt) and the metric tile (`src/blocks/metric-tile.tsx`).
- The app draws SF Symbols; `symbols.ts` draws the same symbols for the web.

## Motion

Motion follows `.agents/skills/apple-design`, `.agents/skills/emil-design-eng`, and `.agents/skills/review-animations`, with durations and curves from the motion tokens.

- Both pages use the light palette, regardless of the system setting.
- The hero keeps the original word entrance and buttons. A phone shows the earlier gift note and plays Recall once over the river illustration in `public/river.webp`. On narrow screens the phone sits below the copy. The Composer lets visitors choose a birthday reminder, a follow-up, or the morning Brief. Replay restarts the selected demo.
- Chats (`chat.ts`), as in the app: your message types into the Composer, the send button presses, and the message lands at 60% opacity until it is sent. The thread scrolls up as each message lands (transform only), and Billy's typing bubble fades in (`duration-standard`) with its dots pulsing (`duration-typing`, `easing-float`). A pressed card button scales to 97% (`duration-quick`); then the buttons fold away under a blur and the set card's detail fades out as the outcome fades in, with a check that settles from half size. An Open Loop turns its ring into a check and strikes through, the Brief's decision strip shows its outcome and the new time, and a Receipt opens with its steps arriving out of a blur, a short stagger apart.
- "What Billy keeps": something you only mentioned is filed and comes back when it matters, a new open loop lands on top while the others step down, and an errand ticks off its steps with its bar filling.
- "See it in the app": the phone plays the selected feature. Use Up and Down on desktop. At 1023px and below, the tabs scroll horizontally and use Left and Right.
- The header is transparent over the illustration and gains a backdrop on scroll. Centered links go straight to Features, App, Self-host, and FAQ. The feature cards use lake, meadow, and pine illustrations. A forest frames the app demo. The footer uses `public/night.webp`. The 404 page uses the river illustration.
- The river moves 36% more slowly than the hero copy and fades out behind the next heading. Feature, forest and footer backgrounds travel 96px relative to their panels. CSS view timelines drive the movement. Browsers without timeline support use `parallax.ts`. Each feature scene follows the pointer on both axes and settles back to center when the pointer leaves. Reduced motion keeps the artwork still.
- Feedback: buttons and chips scale on press; a primary button's chevron steps forward on hover. Billy waves on hover or touch. Tap the water for ripples.
- Everything played runs only while its section is on screen and the tab is visible. Under reduced motion nothing moves: each phone and window shows its finished conversation. Without script the same finished pictures are missing, but every heading, line and link is there.

Verification is described in [docs/verification/site.md](../../docs/verification/site.md).
