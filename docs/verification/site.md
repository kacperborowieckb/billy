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
- Billy is drawn in the HTML before any script runs, with no broken numbers.
- Every looping animation sits inside a `prefers-reduced-motion: no-preference` block.

The tests use only the checked-in files and need no credentials or network access.

## Look at it

Run `pnpm --filter @repo/site dev` and open the printed local address, or `pnpm --filter @repo/site build && pnpm --filter @repo/site preview` for the production build. Check the page at 1440px, at a laptop size (1440×780), and at 390px and 320px wide, with the system set to light and dark, with no sideways scroll.

- Header: each desktop link and each entry of the mobile menu goes to its section, the marker follows the section on screen, and the header stays easy to read over the paintings and the night footer.
- First screen: hand Billy each note. No card covers the headline, another note or Billy.
- The day: scroll slowly, down and up, with a wheel, a trackpad and a finger. The planet follows the scroll with no jump, and the clock, the painting and the chat change together. The last stop is in the evening, not at night. The text on the whole planet fades out before it reaches the header.
- Billy on the planet: he goes on all four legs. He marches on a slow scroll, runs with small jumps and an open mouth on a fast one, steps backwards and looks behind him when you scroll back, with no mirrored flip, and sits down when you stop. His paws land on the grass.
- "Say it once": the sentence is complete, and its paper pieces cover no word.
- "Nothing happens without your yes": press Approve, reload, and press Reject. Billy answers and the lines below do not move. Do the same with the keyboard.
- "Ask him anything": press each question and check that Billy answers it.
- Footer: the torn edge opens to the night, and the page ends in the night color.
- Reduced motion: nothing loops, and all text can still be read.
- Safari on an iPhone: scroll the whole page with the address bar large and small. The paintings continue behind the status bar and the address bar with no plain strip.

Check that no heading or paragraph ends with one word alone on its last line. Headless browsers without a GPU draw the paintings slowly; judge smoothness on a real device.

Deploying (`wrangler deploy` from `apps/site` after a build) changes a public site and needs the repository owner's approval ([decision 0037](../decisions/0037-agent-merge-and-automations.md)). Verification never deploys.
