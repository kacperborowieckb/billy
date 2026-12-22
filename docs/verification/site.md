# Site verification

Run `pnpm --filter @repo/site verify`. It runs `astro check` (types and Astro diagnostics), builds the static site into `apps/site/dist`, and then runs the tests in `apps/site/test` against the build. The tests check:

- The build has exactly the expected pages: `index.html` and `404.html`. Adding or removing a page fails until the test's list changes with it.
- Each page has one `h1`, `lang="en"`, a title, and a description.
- Every image has an `alt` attribute (empty for decoration) and its file exists in the build.
- Every in-page link (`#id`), home-page link (`/#id`), and `aria-labelledby` points at an element that exists.
- The menu lists the sections in the order in which they are on the page.
- Every custom property the CSS reads (`var(--…)`) is defined, so a mistyped or removed token fails the build.
- Every painting that the landscape shader loads has its picture and its map in the build.
- No color is written by hand in `apps/site/src`: colors come from `@repo/tokens`.
- Both pages use the light palette without a theme switch.
- Every looping animation sits inside a `prefers-reduced-motion: no-preference` block.

The tests use only the checked-in files and need no credentials or network access.

## Look at it

On the home page, hand Billy each note and check that no card covers the headline, another note or Billy. Scroll away from the planet and check that its text fades out before the header. In "Nothing happens without your yes", press Approve, reload, and press Reject: Billy answers and the lines below do not move. Do the same with the keyboard.

At `/versions/app` in `pnpm dev`, wait on the first screen: the message comes on the locked phone, a touch opens it, and the seat card lands. Scroll down one scene at a time, and go back up: each scene plays from its start, and no paper object covers the words of the chat. In "He asks before he touches your money", press Reject, then come back and press nothing. Press two questions quickly: only the second gets an answer. Check it at 1440x900, 1280x720, 390px wide and with reduced motion.

Run `pnpm --filter @repo/site dev` and open the printed local address, or `pnpm --filter @repo/site build && pnpm --filter @repo/site preview` for the production build. Check the page at 1440px, at a laptop size (1440×780), and at 390px wide, with the system set to light and dark, with no sideways scroll. Check that the header is a pill on every section, that its marker follows the section on screen, and that it turns dark over the night. Check the centered desktop links and the mobile menu. Check that mist clears from the river, that the water moves, and that the pointer leaves ripples on the water only. Check that the river and beaver are visible, with the phone beside the headline on desktop and below it on mobile. Check that the headline and the phone show at once and do not move with the pointer or the scroll. Scroll slowly through "Say it once" and check that each note reaches Billy, that the headline is complete at the end, and that Billy then holds a star that shines. Scroll through the day, down and up: the clock, the sun, the painting and the window change together, the digits roll once for each time of day, and only one window shows at rest. Press Morning, Afternoon and Evening. In "Nothing happens without your yes", let go early, then hold to the end, then press Undo; do the same with Enter and Space. Move the pointer over the night river and over "Tell Billy.". Watch the phone recall a birthday gift and set a reminder. Move the pointer to Billy and away: he looks at it, his eyes turn happy when it is close, waves on hover, and returns to rest with no jump. Wait without the pointer and check that he does different acts. Pick each conversation under the hero phone, press one again, and check that it finishes without duplicate messages. In "Billy is free on your own account", check that the cabin has smoke, that Billy floats in a slow loop with his arms at rest, turns to face the way he goes and stays in one place under the pointer, that the text is easy to read on the painting, and that the button opens the repository. Pick a few features in "See it in the app", with the arrows, the dashes and the Left and Right keys, and check each one plays to the end. Turn on reduced motion and check that nothing moves, the three feature windows are cards in a row, one press says yes, and every phone and the hero show a finished conversation. On an iPhone in Safari, scroll the whole page with the address bar large and small: each painting of the day continues behind the status bar and the address bar with no plain strip, and the footer ends in the night color. Check that no heading or paragraph ends with one word alone on its last line. Headless browsers without a GPU draw the paintings slowly; judge smoothness on a real device.

Deploying (`wrangler deploy` from `apps/site` after a build) changes a public site and needs the repository owner's approval ([decision 0037](../decisions/0037-agent-merge-and-automations.md)). Verification never deploys.
