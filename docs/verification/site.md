# Site verification

Run `pnpm --filter @repo/site verify`. It runs `astro check` (types and Astro diagnostics), builds the static site into `apps/site/dist`, and then runs the tests in `apps/site/test` against the build. The tests check:

- The build has exactly the expected pages: `index.html` and `404.html`. Adding or removing a page fails until the test's list changes with it.
- Each page has one `h1`, `lang="en"`, a title, and a description.
- Every image has an `alt` attribute (empty for decoration) and its file exists in the build.
- Every in-page link (`#id`), home-page link (`/#id`), and `aria-labelledby` points at an element that exists.
- Every custom property the CSS reads (`var(--…)`) is defined, so a mistyped or removed token fails the build.
- No color is written by hand in `apps/site/src`: colors come from `@repo/tokens`.
- Both pages use the light palette without a theme switch.
- Every looping animation sits inside a `prefers-reduced-motion: no-preference` block.

The tests use only the checked-in files and need no credentials or network access.

## Look at it

Run `pnpm --filter @repo/site dev` and open the printed local address, or `pnpm --filter @repo/site build && pnpm --filter @repo/site preview` for the production build. Check the page at 1440px, at a laptop size (1440×780), and at 390px wide, with the system set to light and dark, with no sideways scroll. Check that the header is transparent at the top and gains a backdrop when you scroll. Check the centered desktop links and the mobile menu. Check that the three feature illustrations fill their cards and the forest frames the app demo. Check that the river and beaver are visible, with the phone beside the headline on desktop and below it on mobile. Watch the phone recall a birthday gift and set a reminder. Hover over Billy and check that his eyes bend into arcs. Check that the star appears only on completion. Select another conversation in the Composer. Replay the chat and check that it finishes without duplicate messages. Pick a few features in "See it in the app", with the mouse and with the arrow keys (Up and Down on desktop, Left and Right on narrow screens), and check each one plays to the end. Check that the river continues behind the next heading and fades out before the feature windows. Scroll both ways. Scroll down 400px from the top. The river should move up about 256px while the headline moves up 400px. Check that the card, forest and footer backgrounds move more slowly than their panels without exposed edges. Move the pointer diagonally across each feature window. The scenery should move in both directions and return to center on exit. Turn on reduced motion and check that nothing moves and every phone and the hero show a finished conversation.

Deploying (`wrangler deploy` from `apps/site` after a build) changes a public site and needs the repository owner's approval ([decision 0037](../decisions/0037-agent-merge-and-automations.md)). Verification never deploys.
