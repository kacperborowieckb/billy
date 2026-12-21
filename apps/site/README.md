# Marketing site

The public site for Billy: a static [Astro](https://docs.astro.build/) project ([decision 0026](../../docs/decisions/0026-marketing-site-stack.md)). It builds plain HTML and CSS, one script that uses [Motion](https://motion.dev/), and React islands only where a shadcn component needs them.

```sh
pnpm --filter @repo/site dev      # local server with reload
pnpm --filter @repo/site build    # writes dist/
pnpm --filter @repo/site verify   # astro check, build, and tests
```

## Where things come from

- Colors, type, spacing, radii, sizes, shadows, and motion: `@repo/tokens/tokens.css`. Never write a value by hand; add a token with a usage note instead ([tokens README](../../packages/tokens/README.md)). The tests refuse a hand-written color.
  - One exception, by the owner's decision: the hero headline (`src/components/hero.astro`) is sized `clamp(46px, min(6.6vw, 9.4vh), 88px)` with a 0.98 line height, so it shrinks with the window's height and the river stays in view on a laptop. Tokens hold fixed lengths, so this one value stays in the component; the wide-screen size is still `display-hero`'s 96px family and face.
- The site uses [River Wisp](art/wisp.svg) for Billy, drawn through [wisp.ts](src/wisp.ts). In a chat, CSS moves him and only task completion shows the star. Everywhere else, an element with `data-billy` gets the rig in `src/billy`.
- The pixel outfits: `@repo/mascot`, through [src/art.ts](src/art.ts). Pixel art is imported as a file URL, drawn with `.px` (`image-rendering: pixelated`), and never redrawn or recolored.
- Standard controls (Button, Accordion, Sheet, Separator) are shadcn/ui components in `src/components/ui`, added with `pnpm dlx shadcn@4.23.0 add <name>` from this folder. Their colors and radii map to the tokens in `src/styles/ui.css`; never give them raw colors. In `.astro` files, style a link with `buttonVariants()`; `asChild` works only inside React components.
- Bubble and Card follow the iOS app (see "The chat comes from the app"). Billy and the pixel world are ours.

## Layout

- `src/pages`: one file per route (`index.astro`, `404.astro`).
- `src/world`: the home page. `journey.astro` is the page and its styles. `story.ts` has the text, times, chats and places of the stops, and `errands.ts` has the notes that you hand to Billy. `world.ts` connects the scroll to the planet, the chat and Billy, `talk.ts` plays the chat of a stop, `ending.astro` is the night part and the footer, `sentence.astro` is the short sentence with paper cut-outs, `rip.astro` with `rip.ts` is the page that rips open and shows the walk through what Billy does, `questions.astro` has the questions that Billy answers, `question.ts` answers the payment that waits for your yes, and `ground.ts` with `ground.frag` bends the painted ground round into a planet. `pnpm --filter @repo/site world` draws that ground from [world.mjs](art/world.mjs) into `public/world.webp`, and `public/world-at-rest.webp`, the still planet that shows until the turning one is ready. It also cuts the houses, trees and the train out as paper pieces into `public/cutouts`. `glide.ts` makes the wheel scroll smoothly with [Lenis](https://github.com/darkroomengineering/lenis); touch and reduced motion keep the browser's own scroll. The sections of the earlier home page are still in `src/components` and `src/scripts`, but no page shows them.
- `src/world/version.ts`: the versions of the home page that we compare. `original` is at `/`; `dusk`, `paper`, `window` and `list` are at `/versions/<name>`. `original`, `dusk` and `paper` share the planet page (`home.astro`); a version sets its stops, notes, latest sky and parts. `look.css` has the colors, `frame.astro` has the header and the footer (`closing.astro`) of every version. The `/versions` pages and the switch at the bottom of the screen exist only in `pnpm dev`, not in the build.
- `src/world/window`: one painting stays beside the page and flows into the next one while conversations scroll past. `week.ts` has the text. `src/world/list`: a to-do list that Billy crosses out as you scroll. `tasks.ts` has the text.
- `src/world/pace.ts`: how the planet and the rip follow the scroll: the scroll length of each walk, the share of the walk that is steady, and the catch-up speed. A longer walk gets a longer scroll, so the speed stays even.
- One column holds the header, the scenes and the night part: `--column` in `site.css`. The menu has the same order as the sections. A white bubble is always Billy who speaks, and a green one is always you.
- `desk.ts` scales the card that Billy gives back to the room between the headline and him. On small screens, `journey.astro` removes the small print from the card, so that the rest stays large enough to read.
- `src/components`: page sections (`header`, `hero`, `keeps`, `explorer`, `yes`, `self-host`, `faq`, `footer`) and `phone`, the iPhone around the app’s chat.
- `src/styles/site.css`: the reset, the content column (`.wrap`), the marketing type classes, landscape illustrations, and the shared motion. `src/styles/chat.css`: the drawn iPhone and the chat inside it, drawn after the iOS app (see "The chat comes from the app").
- `src/landscape`: the WebGL shader that makes a painting move. `paintings.ts` names each painting and its focus, `landscape.ts` draws it, and `landscape.frag` holds the water, wind, mist, sun and lantern.
- `src/billy`: the rig that moves Billy. `billy.ts` gives each part of him a spring and decides his pose, `acts.ts` holds the short acts (wave, hop, hum, stretch, nap, toss the star), and `shapes.ts` draws his eyes. Billy has no mouth: his eyes, arms and body show his mood. Every change goes through the springs, so one act can stop another with no jump.
- `src/scripts`: `site.ts` starts each section: `masthead.ts` (the header), `hero.ts`, `gather.ts` (the notes that Billy collects), `keeps.ts` and `day.ts` (the three windows and the day that they share), `explorer.ts` ("See it in the app"), `yes.ts` (hold to say yes), `self-host.ts` (the cabin), `flight.ts` (Billy floats over the river) and `night.ts` (the footer). `springs.ts` has the shared springs, `media.ts` starts and stops work with a media query, `segments.ts` moves the marker in the header, the hero and the day, `clock.ts` rolls the digits of the day, `reveal.ts` has the headings, `ripples.ts` draws rings on water that the shader does not move, and `scenery.ts` connects a section to its painting. `chat.ts` plays a script in a phone; `markup.ts` builds a message's set card and buttons, the Brief, Open Loops, the Receipt, a metric tile and the Approval card; `symbols.ts` draws the app's symbols; `stories.ts`, `features.ts` and `soon.ts` hold the conversations; `timing.ts` has the waits.

## The chat comes from the app

The iOS app (`apps/mobile`) is the source of truth for every chat on the site. When the app's chat changes, change the site to match.

- The phone shows the app's chat screen: no header, the glass ... button at the top right, and the Composer (attach, the "Message Billy" field, and the microphone that turns into the send button while you type).
- Sizes are the app's sizes in points (`src/chat/metrics.ts`): the chat is drawn at the app's size and zoomed. A phone sets `--phone-scale` with its `--pw` (about `--pw` / 381px), "What Billy keeps" sets its own zoom.
- Each piece has its app file: Bubble groups and the avatar (`bubble.tsx`, `avatar.tsx`), the time separator (`time-separator.tsx`, "Today 7:30"), the typing bubble (`typing-bubble.tsx`), the set card and its buttons (`set-card.tsx`, `card-button.tsx`), the Approval card (`approval-card.tsx`), and the rich cards from `src/lab` and `src/brief` (Brief, Open Loops, Receipt) and the metric tile (`src/blocks/metric-tile.tsx`).
- The app draws SF Symbols; `symbols.ts` draws the same symbols for the web.

## Motion

Motion follows `.agents/skills/apple-design`, `.agents/skills/emil-design-eng`, and `.agents/skills/review-animations`, with durations and curves from the motion tokens.

- Both pages use the light palette, regardless of the system setting.
- The page is one day on the river: morning in the hero, the day in "What Billy keeps", and night in the footer.
- [Motion](https://motion.dev/) drives the scroll, the springs and the reveals. Use a spring from `springs.ts` for pointer and press motion, and `scroll()` for motion that follows the page. [NumberFlow](https://number-flow.barvian.me/) rolls the digits of the clock. The hero words and the phone show at once, with no entrance.
- The paintings are the files in `public`, unchanged. The shader moves them with a map for each painting in `public/maps`: red is water, green is plants that sway, and blue is land and water (no blue is sky). `pnpm --filter @repo/site maps` writes the maps from the shapes in [landscape-maps.mjs](art/landscape-maps.mjs). Run it when a painting changes. The picture under each canvas stays when WebGL 2 is not available.
- Hero: mist clears from the river, the water flows, the cabin has smoke, and the pointer leaves ripples. Nothing in the hero moves with the pointer or the scroll. The phone opens with an earlier chat in it and then plays Recall once. The three buttons under the phone play a birthday reminder, a follow-up, or the morning Brief; press one again to replay it. On narrow screens the phone sits below the copy.
- "Say it once": notes float around Billy. As the page scrolls, he looks at each note and takes it in, and the promise fills in word by word. After the last note he holds up a star that shines.
- Chats (`chat.ts`), as in the app: your message types into the Composer, the send button presses, and the message lands at 60% opacity until it is sent. The thread scrolls up as each message lands (transform only), and Billy's typing bubble fades in (`duration-standard`) with its dots pulsing (`duration-typing`, `easing-float`). A pressed card button scales to 97% (`duration-quick`); then the buttons fold away under a blur and the set card's detail fades out as the outcome fades in, with a check that settles from half size. An Open Loop turns its ring into a check and strikes through, the Brief's decision strip shows its outcome and the new time, and a Receipt opens with its steps arriving out of a blur, a short stagger apart.
- "What Billy keeps": the stage stays in place for one day. One card has the clock, the promise and one window. The clock rolls once to 09:00, 14:25 or 19:02, the sun crosses the sky, and a waterline changes lake to meadow to pines. Each time of day has one window: something you only mentioned comes back when it matters, a new open loop lands on top while the others step down, and an errand ticks off its steps. The Morning, Afternoon and Evening buttons go to each part. Under reduced motion, in a window less than 620px high, or without WebGL 2, the three windows are cards in a row.
- "See it in the app": one feature shows at a time, with its name and one line next to the phone that plays it. Use the arrows, the dashes, or the Left and Right keys.
- Pollen drifts in the forest.
- "Nothing happens without your yes": hold the button and the meadow opens around it. Let go early and it closes. A full hold books the table, and Undo takes it back. Enter and Space hold too. Under reduced motion, or with a click from assistive technology, one press is enough.
- The footer rises over the page as a curve. The pointer is a lantern over the night river, and the letters of "Tell Billy." lift near it.
- The header is one floating pill on every page. A marker shows the section on screen, and the pill turns dark over the night. Centered links go straight to Features, App, Self-host, and FAQ. The 404 page uses the river illustration.
- The forest background travels 96px relative to its panel. CSS view timelines drive this movement. Browsers without timeline support use `parallax.ts`.
- Billy looks at a pointer that comes near, leans to it, and his eyes turn happy when it is close. On hover or touch he waves with happy eyes. When nobody is near, he does one short act after another. In the footer he sleeps until the pointer comes near.
- "Billy is free on your own account": a close view of the cabin from the hero, with its smoke and the water, and one button to the source. Billy floats over the river like a ghost: his arms rest, and the lower edge of his body and his tail move in a slow wave. He turns to face the way he goes, and he stays in one place while the pointer is on him. Setup steps stay in the repository.
- iPhone: Safari shows the page behind the status bar and the floating address bar. A scene that stays in place therefore paints past its own top and bottom on touch screens (`--bleed-above` and `--bleed-below` in `site.css`), and has no background color, because Safari can take the bar color from it. The color of `html` shows where the page ends: the sky at the top, the night at the footer. The header keeps a 12px gap, so that Safari does not read it as a bar.
- Text: headings and paragraphs use `text-wrap: balance`, so that no line ends with one word alone.
- Feedback: buttons scale on press, and the chevron of a primary button steps forward on hover. Text links only change color.
- Everything played runs only while its section is on screen and the tab is visible. Under reduced motion nothing moves: each phone and window shows its finished conversation. Without script the same finished pictures are missing, but every heading, line and link is there.

Verification is described in [docs/verification/site.md](../../docs/verification/site.md).
