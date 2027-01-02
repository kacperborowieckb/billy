# Site verification

Run `pnpm --filter @repo/site verify`. It runs `astro check` (types and Astro diagnostics), builds the static site into `apps/site/dist`, and then runs the tests in `apps/site/test` against the build. The tests check:

- The build has exactly the expected pages: `index.html`, `404.html`, and `privacy/index.html`. Adding or removing a page fails until the test's list changes with it.
- Each page has one `h1`, `lang="en"`, a title, and a description.
- Every image has an `alt` attribute (empty for decoration) and its file exists in the build.
- Every in-page link (`#id`), home-page link (`/#id`), and `aria-labelledby` points at an element that exists.
- Every custom property the CSS reads (`var(--…)`) is defined, so a mistyped or removed token fails the build.
- The home page has the name of each example before any script runs, and a link to the privacy page.
- The pages load no style, font, script, or picture from another site.
- No color is written by hand in `apps/site/src`: colors come from `@repo/tokens`.
- Every page uses the light palette without a theme switch.
- Every looping animation sits inside a `prefers-reduced-motion: no-preference` block.

The tests use only the checked-in files and need no credentials or network access.

## Look at it

Run `pnpm --filter @repo/site dev` and open the printed local address, or `pnpm --filter @repo/site build && pnpm --filter @repo/site preview` for the production build. Check the page at 1440px, 1000px, 390px, and 360px wide, with no sideways scroll.

- The paper has waves, fine tooth, and soft light, and no pattern that repeats. Each grey word on it is easy to read.
- Billy jumps up from behind the window, and his feet stand on its top edge, also after a walk and after a change of the size of the browser window.
- Turn off WebGL, for example with `--disable-gpu --disable-software-rasterizer` in Chrome. The paper is flat, and nothing is missing.
- Each example plays to its end: the words type into the composer, the card grows out of the typing dots, Billy asks before he pays, and no message shows two times.
- In a card, pick another option: the button gets its price. Then wait: the card waits for you. Press the second answer: Billy replies and the conversation ends. Press a bar: its value shows.
- Press names quickly, one after another. Only the last conversation plays.
- Wait for the end of a conversation without a pointer on the page. The next one starts. After a click on a name, it does not.
- Billy walks to a new place for each example, looks at the pointer, and jumps when you click him. His lines are sharp.
- On a phone, use the arrows and swipe on the window. Billy does not cover the headline.
- Turn on reduced motion. Nothing moves, new content only fades in, and each example shows its finished conversation.
- Use only the keyboard. Each name, arrow, and link shows a focus ring.
- Open an address that does not exist. Billy thinks above "Billy looked everywhere."

Deploying (`wrangler deploy` from `apps/site` after a build) changes a public site and needs the repository owner's approval ([decision 0037](../decisions/0037-agent-merge-and-automations.md)). Verification never deploys.
